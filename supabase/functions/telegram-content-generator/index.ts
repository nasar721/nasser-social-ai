const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const SCHEDULER_SECRET = Deno.env.get("TELEGRAM_SCHEDULER_SECRET") ?? "";
const OWNER_TZ = "Asia/Aden";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8" },
});

async function db(path: string, init: RequestInit = {}) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      authorization: "Bearer " + SERVICE_KEY,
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

function localDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: OWNER_TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function scheduledAt(date: string, hour: number) {
  return new Date(date + "T" + String(hour).padStart(2, "0") + ":00:00+03:00").toISOString();
}

const ADHKAR = [
  {
    text: "سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ.",
    source: "صحيح البخاري وصحيح مسلم",
  },
  {
    text: "لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ.",
    source: "صحيح البخاري وصحيح مسلم",
  },
  {
    text: "أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ.",
    source: "صحيح البخاري",
  },
  {
    text: "لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ.",
    source: "صحيح البخاري وصحيح مسلم",
  },
];

async function generateThemedPosts(category: string, title: string, date: string) {
  if (!GEMINI_API_KEY) throw new Error("gemini_not_configured");
  const categoryRules: Record<string, string> = {
    confessions: "خواطر إنسانية واعترافات وتأملات وتجارب حياتية بلغة راقية، دون ادعاء أن النص تجربة شخصية حقيقية.",
    humor: "مواقف فكاهية ونكات خفيفة وألغاز مرحة مناسبة للعائلة، بلا إساءة أو تنمر أو محتوى مهين.",
    general: "معلومات خفيفة نافعة وخواطر اجتماعية عامة، مع تجنب الادعاءات غير الموثقة.",
  };
  const rule = categoryRules[category] ?? categoryRules.general;
  const prompt = [
    "أنت محرر محتوى لقناة تيليجرام عربية.",
    "أنشئ منشورين مختلفين تماماً، جاهزين للنشر، باللغة العربية السليمة.",
    "موضوع القناة: " + title + ". التصنيف: " + category + ".",
    "التوجيه التحريري: " + rule,
    "كل منشور بين 250 و650 حرفاً، مع افتتاحية جذابة وخاتمة مناسبة.",
    "لا تضع أذكاراً أو آيات أو أحاديث أو اقتباسات منسوبة في هذين المنشورين.",
    "لا تكرر الفكرة أو الصياغة، ولا تضف وعوداً أو حقائق غير موثقة.",
    "أعد JSON صالحاً فقط بالشكل: { \"posts\": [\"النص الأول\", \"النص الثاني\"] }",
    "تاريخ خطة النشر: " + date,
  ].join("\n");

  let result: any = null;
  let providerSucceeded = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(GEMINI_MODEL) + ":generateContent",
      {
        method: "POST",
        headers: { "x-goog-api-key": GEMINI_API_KEY, "content-type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.65,
            maxOutputTokens: 4096,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                posts: { type: "ARRAY", minItems: 2, maxItems: 2, items: { type: "STRING" } },
              },
              required: ["posts"],
            },
          },
        }),
      },
    );
    result = await response.json().catch(() => null);
    if (response.ok) {
      providerSucceeded = true;
      break;
    }
    const providerCode = result?.error?.status ?? result?.error?.code ?? response.status;
    const temporarilyUnavailable = response.status === 503 || providerCode === "UNAVAILABLE";
    if (temporarilyUnavailable && attempt === 0) {
      console.warn("Gemini temporarily unavailable; retrying once after 1500ms", GEMINI_MODEL);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      continue;
    }
    throw new Error("gemini_request_failed_" + providerCode);
  }
  if (!providerSucceeded) throw new Error("gemini_request_failed_unavailable");
  const candidate = result?.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") throw new Error("gemini_output_truncated");
  if (!candidate?.content?.parts?.length) {
    const reason = candidate?.finishReason ?? result?.promptFeedback?.blockReason ?? "empty_response";
    throw new Error("gemini_no_content_" + String(reason).toLowerCase());
  }
  const raw = candidate.content.parts.map((part: any) => part?.text ?? "").join("").trim();
  if (!raw) throw new Error("empty_generation");
  const unfenced = raw.replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "").trim();
  const firstBrace = unfenced.indexOf("{");
  const lastBrace = unfenced.lastIndexOf("}");
  if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error("gemini_invalid_json_response");
  let parsed: any;
  try {
    parsed = JSON.parse(unfenced.slice(firstBrace, lastBrace + 1));
  } catch {
    throw new Error("gemini_invalid_json_response");
  }
  if (!Array.isArray(parsed?.posts) || parsed.posts.length !== 2) throw new Error("invalid_generation_shape");
  const posts = parsed.posts.map((item: unknown) => String(item).trim());
  if (posts.some((item: string) => item.length < 120 || item.length > 3900)) throw new Error("invalid_post_length");
  if (new Set(posts).size !== 2) throw new Error("duplicate_generated_posts");
  return posts;
}

function pickDhikr(date: string, channelId: string) {
  const seed = [...(date + channelId)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const item = ADHKAR[seed % ADHKAR.length];
  return "🌿 ذكر اليوم\n\n" + item.text + "\n\nالمصدر: " + item.source +
    "\n\nاللهم اجعل ألسنتنا عامرة بذكرك.";
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY || !SCHEDULER_SECRET) return json({ error: "generator_not_configured" }, 503);
  if (req.headers.get("x-telegram-scheduler-secret") !== SCHEDULER_SECRET) return json({ error: "unauthorized" }, 401);

  const date = localDate();
  let channels: any[];
  try {
    channels = await db(
      "telegram_managed_channels?select=id,title,category,added_by_telegram_id,status,can_post_messages,auto_publish_enabled&status=eq.active&can_post_messages=eq.true&auto_publish_enabled=eq.true",
    ) as any[];
  } catch {
    return json({ error: "channel_read_failed" }, 500);
  }

  // Safe live-provider check: reads eligible channels and calls Gemini, but performs no DB writes.
  // The scheduler secret is still required; never enable this mode from the public bot UI.
  if (req.headers.get("x-nasser-generator-dry-run") === "true") {
    const dryResults: Array<{ channel_id: string; outcome: string; generated_posts?: number; dhikr_validated?: boolean }> = [];
    for (const channel of channels) {
      try {
        const themed = await generateThemedPosts(
          String(channel.category ?? "general"),
          String(channel.title ?? "قناة عربية"),
          date,
        );
        const dhikr = pickDhikr(date, String(channel.id));
        dryResults.push({
          channel_id: channel.id,
          outcome: "dry_run_ok",
          generated_posts: themed.length,
          dhikr_validated: dhikr.length > 0,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 100) : "generation_failed";
        console.error("Telegram content dry-run failed", channel.id, reason);
        dryResults.push({ channel_id: channel.id, outcome: "failed" });
      }
    }
    const failed = dryResults.filter((item) => item.outcome !== "dry_run_ok").length;
    return json({
      ok: failed === 0,
      mode: "dry_run",
      writes_performed: 0,
      local_date: date,
      channels_checked: channels.length,
      channels_passed: dryResults.length - failed,
      channels_failed: failed,
      results: dryResults,
    }, failed === 0 ? 200 : 502);
  }

  const results: Array<{ channel_id: string; outcome: string; posts_created?: number }> = [];
  for (const channel of channels) {
    let runId: string | undefined;
    try {
      const claim = await db("telegram_content_generation_runs?on_conflict=channel_id,local_date", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify([{
          channel_id: channel.id,
          local_date: date,
          status: "processing",
        }]),
      }) as any[];
      if (claim?.length) {
        runId = claim[0].id;
      } else {
        const existing = await db(
          "telegram_content_generation_runs?select=id,status,posts_created&channel_id=eq." +
            encodeURIComponent(String(channel.id)) + "&local_date=eq." + encodeURIComponent(date) + "&limit=1",
        ) as any[];
        const failedRun = existing?.[0];
        if (!failedRun || failedRun.status !== "failed" || Number(failedRun.posts_created) !== 0) {
          results.push({ channel_id: channel.id, outcome: "already_generated_or_claimed" });
          continue;
        }

        const existingPosts = await db(
          "telegram_channel_posts?select=id,scheduled_at,status&channel_id=eq." +
            encodeURIComponent(String(channel.id)) + "&scheduled_at=gte." +
            encodeURIComponent(scheduledAt(date, 0)) + "&scheduled_at=lt." +
            encodeURIComponent(scheduledAt(date, 24)),
        ) as any[];
        const targetTimes = [9, 15, 21].map((hour) => new Date(scheduledAt(date, hour)).getTime());
        const hasTargetSlot = (existingPosts ?? []).some((post: any) =>
          targetTimes.includes(new Date(post.scheduled_at).getTime()) &&
          ["scheduled", "published", "publishing"].includes(String(post.status))
        );
        if (hasTargetSlot) {
          results.push({ channel_id: channel.id, outcome: "retry_blocked_existing_posts" });
          continue;
        }

        const retryClaim = await db(
          "telegram_content_generation_runs?id=eq." + encodeURIComponent(String(failedRun.id)) + "&status=eq.failed",
          {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({ status: "processing", error_code: null, completed_at: null }),
          },
        ) as any[];
        if (!retryClaim?.length) {
          results.push({ channel_id: channel.id, outcome: "already_claimed" });
          continue;
        }
        runId = failedRun.id;
      }

      const themed = await generateThemedPosts(String(channel.category ?? "general"), String(channel.title ?? "قناة عربية"), date);
      const ownerId = Number(channel.added_by_telegram_id);
      if (!Number.isSafeInteger(ownerId)) throw new Error("invalid_channel_owner");

      const rows = [
        { content: themed[0], scheduled_at: scheduledAt(date, 9) },
        { content: themed[1], scheduled_at: scheduledAt(date, 15) },
        { content: pickDhikr(date, String(channel.id)), scheduled_at: scheduledAt(date, 21) },
      ].map((post) => ({
        channel_id: channel.id,
        created_by_telegram_id: ownerId,
        content: post.content,
        status: "scheduled",
        scheduled_at: post.scheduled_at,
        approved_by_telegram_id: ownerId,
        approved_at: new Date().toISOString(),
      }));

      await db("telegram_channel_posts", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(rows),
      });
      await db("telegram_content_generation_runs?id=eq." + encodeURIComponent(runId), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "completed", posts_created: 3, completed_at: new Date().toISOString(), error_code: null }),
      });
      results.push({ channel_id: channel.id, outcome: "scheduled", posts_created: 3 });
    } catch (error) {
      if (runId) {
        try {
          await db("telegram_content_generation_runs?id=eq." + encodeURIComponent(runId), {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ status: "failed", error_code: error instanceof Error ? error.message.slice(0, 100) : "generation_failed" }),
          });
        } catch { /* Keep the run record for audit if recovery fails. */ }
      }
      console.error("Telegram content generation failed", channel.id, error);
      results.push({ channel_id: channel.id, outcome: "failed" });
    }
  }

  return json({ ok: true, local_date: date, channels_checked: channels.length, results });
});
