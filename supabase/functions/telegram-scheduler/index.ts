const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const SCHEDULER_SECRET = Deno.env.get("TELEGRAM_SCHEDULER_SECRET") ?? "";
const TELEGRAM_REQUEST_TIMEOUT_MS = 15_000;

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
  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error("database_request_failed_" + response.status +
      (errorBody ? "_" + errorBody.slice(0, 160) : ""));
  }

  // PostgREST may return an empty body for 201/200 when Prefer: return=minimal.
  // Never parse an empty successful response as JSON.
  if (response.status === 204) return null;
  const responseText = await response.text();
  if (!responseText.trim()) return null;
  try {
    return JSON.parse(responseText);
  } catch {
    throw new Error("database_invalid_json_response");
  }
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

async function notifyOwner(ownerId: number, channelTitle: string, postId: string, errorCode: string) {
  const response = await fetch("https://api.telegram.org/bot" + TELEGRAM_BOT_TOKEN + "/sendMessage", {
    method: "POST",
    signal: AbortSignal.timeout(TELEGRAM_REQUEST_TIMEOUT_MS),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: ownerId,
      text: [
        "⚠️ تنبيه من NASSER AI",
        "تعذر تأكيد حالة منشور مجدول، لذلك أوقفنا إعادة إرساله تلقائياً لتجنب التكرار.",
        "القناة: " + channelTitle,
        "معرّف المنشور: " + postId,
        "الحالة: ambiguous",
        "رمز الحالة: " + errorCode,
        "يرجى مراجعة المنشور في لوحة إدارة البوت قبل أي إعادة محاولة.",
      ].join("\n"),
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) throw new Error("owner_alert_failed");
}

const OWNER_ALERT_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
const OWNER_ALERT_MAX_ATTEMPTS = OWNER_ALERT_RETRY_DELAYS_MS.length + 1;

async function deliverOwnerAlert(post: any, attempt: number, expectedCode: string) {
  const sendingCode = "owner_alert_sending_" + attempt;
  const claimed = await db(
    "telegram_channel_posts?id=eq." + encodeURIComponent(post.id) +
    "&status=eq.ambiguous&error_code=eq." + encodeURIComponent(expectedCode),
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ error_code: sendingCode, last_attempt_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
    },
  ) as any[];
  if (!claimed?.length) return "skipped";

  try {
    const channels = await db(
      "telegram_managed_channels?select=id,title,added_by_telegram_id&id=eq." + encodeURIComponent(post.channel_id),
    ) as any[];
    const channel = channels[0];
    const ownerId = Number(channel?.added_by_telegram_id);
    if (!Number.isSafeInteger(ownerId)) throw new Error("invalid_channel_owner");
    await notifyOwner(ownerId, String(channel?.title ?? "قناة تيليجرام"), post.id, String(post.error_code ?? "ambiguous"));
    await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.ambiguous&error_code=eq." + sendingCode, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ error_code: "owner_alert_sent", updated_at: new Date().toISOString() }),
    });
    return "sent";
  } catch (error) {
    const nextCode = attempt >= OWNER_ALERT_MAX_ATTEMPTS
      ? "owner_alert_exhausted"
      : "owner_alert_retry_" + attempt + "_failed";
    try {
      await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.ambiguous&error_code=eq." + sendingCode, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ error_code: nextCode, last_attempt_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
      });
    } catch (recordError) {
      console.error("Telegram owner alert retry state update failed", post.id, recordError);
    }
    console.error("Telegram stale-post owner alert failed", post.id, error);
    return "failed";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!SCHEDULER_SECRET || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !TELEGRAM_BOT_TOKEN) {
    return json({ error: "scheduler_not_configured" }, 503);
  }
  if (req.headers.get("x-telegram-scheduler-secret") !== SCHEDULER_SECRET) {
    return json({ error: "unauthorized" }, 401);
  }

  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const staleStats = { checked: 0, marked_ambiguous: 0, alerts_sent: 0, alerts_failed: 0 };

  // A processing record older than ten minutes may already have reached Telegram.
  // Move it to a non-retryable state; never resend it automatically.
  try {
    const stalePosts = await db(
      "telegram_channel_posts?select=id,channel_id,attempt_count,last_attempt_at&status=eq.processing&last_attempt_at=lt." +
      encodeURIComponent(staleCutoff) + "&order=last_attempt_at.asc&limit=50",
    ) as any[];
    staleStats.checked = stalePosts.length;

    for (const stalePost of stalePosts) {
      const changed = await db(
        "telegram_channel_posts?id=eq." + encodeURIComponent(stalePost.id) +
        "&status=eq.processing&last_attempt_at=lt." + encodeURIComponent(staleCutoff),
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            status: "ambiguous",
            error_code: "stale_processing_timeout_ambiguous",
            updated_at: new Date().toISOString(),
          }),
        },
      ) as any[];
      if (!changed?.length) continue;

      staleStats.marked_ambiguous += 1;
      const attempt = Number(stalePost.attempt_count ?? 0);
      await logAttempt(
        stalePost.id,
        stalePost.channel_id,
        Math.max(1, attempt),
        "ambiguous",
        undefined,
        "stale_processing_timeout_ambiguous",
      );

      const alertResult = await deliverOwnerAlert(
        { ...stalePost, error_code: "stale_processing_timeout_ambiguous" },
        1,
        "stale_processing_timeout_ambiguous",
      );
      if (alertResult === "sent") staleStats.alerts_sent += 1;
      else if (alertResult === "failed") staleStats.alerts_failed += 1;
    }
  } catch (error) {
    console.error("Telegram stale-processing monitor failed", error);
  }

  // Retry owner notifications only; ambiguous posts remain non-publishable.
  try {
    const retryPosts = await db(
      "telegram_channel_posts?select=id,channel_id,error_code,last_attempt_at&status=eq.ambiguous&or=(error_code.like.owner_alert_retry_*,error_code.like.owner_alert_sending_*)&order=last_attempt_at.asc&limit=100",
    ) as any[];
    for (const post of retryPosts) {
      const match = String(post.error_code ?? "").match(/^owner_alert_(retry|sending)_(\d+)(?:_failed)?$/);
      if (!match) continue;
      const previousAttempt = Number(match[2]);
      const lastAttempt = Date.parse(String(post.last_attempt_at ?? ""));
      if (previousAttempt < 1 || previousAttempt > OWNER_ALERT_MAX_ATTEMPTS || !Number.isFinite(lastAttempt)) continue;
      if (previousAttempt === OWNER_ALERT_MAX_ATTEMPTS) {
        if (match[1] === "sending" && now.getTime() - lastAttempt >= 10 * 60_000) {
          await db("telegram_channel_posts?id=eq." + encodeURIComponent(post.id) + "&status=eq.ambiguous&error_code=eq." + encodeURIComponent(String(post.error_code)), {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ error_code: "owner_alert_exhausted", updated_at: new Date().toISOString() }),
          });
        }
        continue;
      }
      const nextAttempt = previousAttempt + 1;
      const waitMs = match[1] === "sending" ? 10 * 60_000 : OWNER_ALERT_RETRY_DELAYS_MS[previousAttempt - 1];
      if (now.getTime() - lastAttempt < waitMs) continue;
      const retryResult = await deliverOwnerAlert(post, nextAttempt, String(post.error_code));
      if (retryResult === "sent") staleStats.alerts_sent += 1;
      else if (retryResult === "failed") staleStats.alerts_failed += 1;
    }
  } catch (error) {
    console.error("Telegram owner alert retry scan failed", error);
  }

  let due: any[];
  try {
    due = await db(
      "telegram_channel_posts?select=id,channel_id,content,attempt_count,scheduled_at&status=eq.scheduled&scheduled_at=lte." +
      encodeURIComponent(now.toISOString()) + "&order=scheduled_at.asc&limit=20",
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
      console.info("Telegram send request started", { postId: post.id, attempt });
      let telegramResponse: Response;
      try {
        telegramResponse = await fetch("https://api.telegram.org/bot" + TELEGRAM_BOT_TOKEN + "/sendMessage", {
          method: "POST",
          signal: AbortSignal.timeout(TELEGRAM_REQUEST_TIMEOUT_MS),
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

      console.info("Telegram send response received", { postId: post.id, status: telegramResponse.status, ok: telegramResponse.ok });
      let telegramResult: any = null;
      try { telegramResult = await telegramResponse.json(); } catch { /* response body unavailable */ }
      console.info("Telegram send response parsed", { postId: post.id, accepted: telegramResult?.ok === true, messageId: telegramResult?.result?.message_id ?? null });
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

      const rawMessageId = Number(telegramResult?.result?.message_id);
      const messageId = Number.isSafeInteger(rawMessageId) && rawMessageId > 0 ? rawMessageId : null;
      try {
        // A slow Telegram response can race the stale-processing monitor. Reconcile
        // both processing and ambiguous states after Telegram has positively accepted
        // the message; never send the message again as part of this recovery.
        const persisted = await db(
          "telegram_channel_posts?id=eq." + encodeURIComponent(post.id) +
          "&status=in.(processing,ambiguous)&attempt_count=eq." + attempt,
          {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({
              status: "published",
              published_at: new Date().toISOString(),
              telegram_message_id: messageId,
              error_code: null,
              updated_at: new Date().toISOString(),
            }),
          },
        ) as any[];
        if (!persisted?.length) throw new Error("publish_state_conflict_after_telegram_accept");

        // Update the existing attempt log rather than leaving a stale ambiguous row.
        // If no matching log exists, create the definitive published record.
        try {
          const updatedLogs = await db(
            "telegram_channel_publish_logs?post_id=eq." + encodeURIComponent(post.id) +
            "&attempt_number=eq." + attempt + "&outcome=in.(claimed,ambiguous)",
            {
              method: "PATCH",
              headers: { Prefer: "return=representation" },
              body: JSON.stringify({
                outcome: "published",
                telegram_message_id: messageId,
                error_code: null,
              }),
            },
          ) as any[];
          if (!updatedLogs?.length) {
            await logAttempt(post.id, post.channel_id, attempt, "published", messageId ?? undefined);
          }
        } catch (logError) {
          // The post is already confirmed as published. A log failure must not
          // change its status or cause a second Telegram send.
          console.error("Telegram publish audit-log update failed", post.id, logError);
        }
        results.push({ post_id: post.id, outcome: "published" });
      } catch (recordError) {
        // Telegram accepted the post. Keep it non-retryable even if persistence
        // fails or the stale monitor changed its state during the request.
        try {
          await db(
            "telegram_channel_posts?id=eq." + encodeURIComponent(post.id) +
            "&status=in.(processing,ambiguous)&attempt_count=eq." + attempt,
            {
              method: "PATCH",
              headers: { Prefer: "return=minimal" },
              body: JSON.stringify({
                status: "ambiguous",
                error_code: "publish_record_update_failed",
                updated_at: new Date().toISOString(),
              }),
            },
          );
        } catch { /* Leave the existing lock/state untouched rather than risk a duplicate. */ }
        console.error("Telegram accepted post but publish state could not be confirmed", post.id, recordError);
        results.push({ post_id: post.id, outcome: "ambiguous_recording_failure" });
      }
    } catch (error) {
      console.error("Telegram scheduler item failed", post?.id, error);
      results.push({ post_id: String(post?.id ?? "unknown"), outcome: "processing_error" });
    }
  }

  return json({ ok: true, checked: due.length, stale_processing: staleStats, results });
});
