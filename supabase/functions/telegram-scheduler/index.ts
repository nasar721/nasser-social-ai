const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const SCHEDULER_SECRET = Deno.env.get("TELEGRAM_SCHEDULER_SECRET") ?? "";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" },
});

async function db(path: string, init: RequestInit = {}) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      authorization: "Bearer " + SUPABASE_SERVICE_ROLE_KEY,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) throw new Error("database_request_failed_" + response.status);
  if (response.status === 204) return null;
  return await response.json();
}

async function logAttempt(postId: string, channelId: string, attempt: number, outcome: string, messageId?: number, errorCode?: string) {
  await db("telegram_channel_publish_logs", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify([{
      post_id: postId,
      channel_id: channelId,
      attempt_number: attempt,
      outcome,
      telegram_message_id: messageId ?? null,
      error_code: errorCode ?? null,
    }]),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!SCHEDULER_SECRET || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !TELEGRAM_BOT_TOKEN) {
    return json({ error: "scheduler_not_configured" }, 503);
  }
  if (req.headers.get("x-telegram-scheduler-secret") !== SCHEDULER_SECRET) {
    return json({ error: "unauthorized" }, 401);
  }

  const now = new Date().toISOString();
  let due: any[];
  try {
    due = await db(
      "telegram_channel_posts?select=id,channel_id,content,attempt_count,scheduled_at&status=eq.scheduled&scheduled_at=lte." +
      encodeURIComponent(now) + "&order=scheduled_at.asc&limit=20",
    ) as any[];
  } catch (error) {
    console.error("Telegram scheduler queue read failed", error);
    return json({ error: "queue_read_failed" }, 500);
  }

  const results: Array<{ post_id: string; outcome: string }> = [];
  for (const post of due) {
    try {
      const channels = await db(
        "telegram_managed_channels?select=id,chat_id,status,can_post_messages,auto_publish_enabled&id=eq." +
        encodeURIComponent(post.channel_id),
      ) as any[];
      const channel = channels[0];
      if (!channel || channel.status !== "active" || channel.can_post_messages !== true || channel.auto_publish_enabled !== true) {
        results.push({ post_id: post.id, outcome: "skipped_channel_not_enabled" });
        continue;
      }

      const attempt = Number(post.attempt_count ?? 0) + 1;
      if (attempt > 3) {
        await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.scheduled", {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "failed", error_code: "attempt_limit_reached", updated_at: new Date().toISOString() }),
        });
        await logAttempt(post.id, post.channel_id, Math.min(attempt, 10), "failed", undefined, "attempt_limit_reached");
        results.push({ post_id: post.id, outcome: "failed_attempt_limit" });
        continue;
      }

      const claimed = await db(
        "telegram_channel_posts?id=eq." + encodeURIComponent(post.id) +
        "&status=eq.scheduled&attempt_count=eq." + Number(post.attempt_count ?? 0),
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            status: "processing",
            attempt_count: attempt,
            last_attempt_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
        },
      ) as any[];
      if (!claimed?.length) continue;

      await logAttempt(post.id, post.channel_id, attempt, "claimed");
      let telegramResponse: Response;
      try {
        telegramResponse = await fetch("https://api.telegram.org/bot" + TELEGRAM_BOT_TOKEN + "/sendMessage", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: channel.chat_id, text: post.content }),
        });
      } catch {
        // A transport failure may happen after Telegram accepted the message.
        // Never retry automatically because that could create a duplicate.
        await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.processing", {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "ambiguous", error_code: "telegram_transport_ambiguous", updated_at: new Date().toISOString() }),
        });
        await logAttempt(post.id, post.channel_id, attempt, "ambiguous", undefined, "telegram_transport_ambiguous");
        results.push({ post_id: post.id, outcome: "ambiguous" });
        continue;
      }

      let telegramResult: any = null;
      try { telegramResult = await telegramResponse.json(); } catch { /* response body unavailable */ }
      if (!telegramResponse.ok || telegramResult?.ok !== true) {
        const errorCode = "telegram_api_rejected_" + telegramResponse.status;
        await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.processing", {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "failed", error_code: errorCode, updated_at: new Date().toISOString() }),
        });
        await logAttempt(post.id, post.channel_id, attempt, "failed", undefined, errorCode);
        results.push({ post_id: post.id, outcome: "failed" });
        continue;
      }

      const messageId = Number(telegramResult?.result?.message_id);
      try {
        await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.processing", {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({
            status: "published",
            published_at: new Date().toISOString(),
            telegram_message_id: Number.isSafeInteger(messageId) ? messageId : null,
            error_code: null,
            updated_at: new Date().toISOString(),
          }),
        });
        await logAttempt(post.id, post.channel_id, attempt, "published", Number.isSafeInteger(messageId) ? messageId : undefined);
        results.push({ post_id: post.id, outcome: "published" });
      } catch {
        // Telegram accepted the post; keep it non-retryable and report ambiguity.
        try {
          await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.processing", {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ status: "ambiguous", error_code: "publish_record_update_failed", updated_at: new Date().toISOString() }),
          });
        } catch { /* Leave processing locked rather than risk a duplicate. */ }
        results.push({ post_id: post.id, outcome: "ambiguous_recording_failure" });
      }
    } catch (error) {
      console.error("Telegram scheduler item failed", post?.id, error);
      results.push({ post_id: String(post?.id ?? "unknown"), outcome: "processing_error" });
    }
  }

  return json({ ok: true, checked: due.length, results });
});
