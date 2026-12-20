import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
const SERVICE_KEY = secretMap ? JSON.parse(secretMap)["default"] : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const GRAPH_VERSION = Deno.env.get("META_GRAPH_API_VERSION") ?? "v27.0";
const ALLOWED_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "https://nasser-social-ai-git-feat-meta-page-connection-nasar721.vercel.app",
  "https://nasser-social-ai-git-feat-meta-adkar-publishing-nasar721.vercel.app",
  "https://nasser-social-khj04v5um-nasar721.vercel.app",
]);
const TARGET_ACCOUNT_IDS = [
  "6da6ed62-73fe-4429-a3f4-41c548244a42",
  "8e0a513b-ef4c-4b6e-a7a3-82d345d43409",
];
const APPROVED_POST = `🌿 دعاء قرآني يملأ القلب رجاءً
﴿رَبَّنَا آمَنَّا فَاغْفِرْ لَنَا وَارْحَمْنَا وَأَنتَ خَيْرُ الرَّاحِمِينَ﴾
📖 سورة المؤمنون – الآية 109.
اللهم اغفر لنا وارحمنا، واجعلنا من عبادك الصالحين.
🤍 لا تنسَ أن تذكر الله، وشارك الدعاء مع من تحب.
#أذكار #أدعية_قرآنية #ذكر_الله`;

const admin = createClient(SUPABASE_URL, SERVICE_KEY ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

function reply(req: Request, body: unknown, status = 200) {
  const origin = req.headers.get("Origin") ?? "";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "null",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}
async function requireUser(req: Request) {
  const header = req.headers.get("Authorization") ?? "";
  const jwt = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!jwt) return null;
  const { data, error } = await admin.auth.getUser(jwt);
  return error || !data.user ? null : data.user;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return reply(req, { ok: true });
  if (req.method !== "POST") return reply(req, { error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return reply(req, { error: "server_not_configured" }, 503);
  const origin = req.headers.get("Origin") ?? "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply(req, { error: "origin_not_allowed" }, 403);
  const user = await requireUser(req);
  if (!user) return reply(req, { error: "unauthorized" }, 401);

  let body: { action?: string };
  try { body = await req.json(); } catch { return reply(req, { error: "invalid_json" }, 400); }
  if (body.action !== "publish_approved_adkar") return reply(req, { error: "unknown_action" }, 400);

  try {
    const contentHash = await sha256(APPROVED_POST);
    const { data: accounts, error: accountError } = await admin.from("social_accounts")
      .select("id, user_id, external_account_id, display_name, connection_status")
      .eq("user_id", user.id).eq("provider", "meta").eq("account_kind", "page")
      .in("id", TARGET_ACCOUNT_IDS);
    if (accountError) throw new Error("account_lookup_failed");
    const accountById = new Map((accounts ?? []).map(account => [account.id, account]));
    const results: Array<{ page_name: string; status: string; permalink?: string | null; error?: string }> = [];

    for (const accountId of TARGET_ACCOUNT_IDS) {
      const account = accountById.get(accountId);
      if (!account || account.connection_status !== "connected" || !account.external_account_id) {
        results.push({ page_name: account?.display_name ?? "صفحة غير متاحة", status: "failed", error: "page_not_connected" });
        continue;
      }
      const { data: credential, error: credentialError } = await admin.from("meta_page_credentials")
        .select("page_access_token, tasks")
        .eq("social_account_id", accountId).eq("user_id", user.id).maybeSingle();
      if (credentialError || !credential?.page_access_token) {
        results.push({ page_name: account.display_name, status: "failed", error: "page_credential_missing" });
        continue;
      }
      const tasks = Array.isArray(credential.tasks) ? credential.tasks : [];
      if (!tasks.some((task: string) => ["CREATE_CONTENT", "PROFILE_PLUS_CREATE_CONTENT", "MANAGE", "PROFILE_PLUS_MANAGE", "PROFILE_PLUS_FULL_CONTROL"].includes(task))) {
        results.push({ page_name: account.display_name, status: "failed", error: "page_create_content_task_missing" });
        continue;
      }

      const { data: logRow, error: logError } = await admin.from("meta_adkar_publish_log")
        .insert({
          user_id: user.id, social_account_id: accountId, content_hash: contentHash,
          content: APPROVED_POST, status: "publishing",
        }).select("id").single();
      if (logError) {
        if (logError.code === "23505") {
          const { data: prior } = await admin.from("meta_adkar_publish_log")
            .select("status, permalink").eq("social_account_id", accountId)
            .eq("content_hash", contentHash).maybeSingle();
          results.push({
            page_name: account.display_name,
            status: prior?.status === "published" ? "already_published" : "failed",
            permalink: prior?.permalink ?? null,
            error: prior?.status === "published" ? undefined : "previous_attempt_requires_review",
          });
        } else {
          results.push({ page_name: account.display_name, status: "failed", error: "publish_log_write_failed" });
        }
        continue;
      }

      try {
        const url = `https://graph.facebook.com/${GRAPH_VERSION}/${account.external_account_id}/feed`;
        const form = new URLSearchParams({ message: APPROVED_POST });
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${credential.page_access_token}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form,
        });
        const payload = await response.json();
        if (!response.ok || payload.error || !payload.id) {
          const graphCode = String(payload.error?.code ?? "meta_publish_failed");
          await admin.from("meta_adkar_publish_log").update({
            status: "failed", http_status: response.status, error_code: graphCode,
          }).eq("id", logRow.id);
          results.push({
            page_name: account.display_name, status: "failed",
            error: graphCode === "200" ? "meta_permission_denied" : graphCode,
          });
          continue;
        }

        let permalink: string | null = null;
        try {
          const linkUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${payload.id}`);
          linkUrl.searchParams.set("fields", "permalink_url");
          const linkResponse = await fetch(linkUrl, {
            headers: { "Authorization": `Bearer ${credential.page_access_token}` },
          });
          const linkPayload = await linkResponse.json();
          if (linkResponse.ok && typeof linkPayload.permalink_url === "string") permalink = linkPayload.permalink_url;
        } catch { /* Publishing confirmation remains valid if permalink lookup is unavailable. */ }

        await admin.from("meta_adkar_publish_log").update({
          status: "published", provider_post_id: String(payload.id), permalink,
          http_status: response.status, published_at: new Date().toISOString(),
        }).eq("id", logRow.id);
        results.push({ page_name: account.display_name, status: "published", permalink });
      } catch {
        await admin.from("meta_adkar_publish_log").update({
          status: "failed", error_code: "network_error",
        }).eq("id", logRow.id);
        results.push({ page_name: account.display_name, status: "failed", error: "network_error" });
      }
    }

    const published = results.filter(item => item.status === "published" || item.status === "already_published").length;
    return reply(req, { success: published === TARGET_ACCOUNT_IDS.length, results });
  } catch (error) {
    const safe = error instanceof Error ? error.message : "internal_error";
    console.error("meta-publish failed", safe);
    return reply(req, { error: safe, message: "تعذر تجهيز النشر. لم يتم تأكيد أي منشور دون رد ناجح من Meta." }, 500);
  }
});
