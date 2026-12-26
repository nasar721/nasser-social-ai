import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const secretMapRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
let SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
try {
  if (secretMapRaw) SERVICE_KEY = JSON.parse(secretMapRaw).default ?? SERVICE_KEY;
} catch {
  console.error("Invalid Supabase secret map");
}
const GRAPH_VERSION = Deno.env.get("META_GRAPH_API_VERSION") ?? "v27.0";
const ALLOWED_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "https://nasser-social-ai-git-feat-reports-and-adkar-rec-616f49-nasar721.vercel.app",
  "https://nasser-social-ai-git-feat-meta-page-connection-nasar721.vercel.app",
  "https://nasser-social-ai-git-feat-meta-adkar-publishing-nasar721.vercel.app",
  "https://nasser-social-ai-git-feat-facebook-adkar-safe-publishing-nasar721.vercel.app",
  "https://nasser-social-ai-git-feat-ai-analytics-repair-nasar721.vercel.app",
  "https://nasser-social-f91uq6t6n-nasar721.vercel.app",
  "https://nasser-social-khj04v5um-nasar721.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function respond(origin: string | null, body: unknown, status = 200) {
  const headers = new Headers({
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return respond(null, { error: "origin_not_allowed" }, 403);
  if (req.method === "OPTIONS") return respond(origin, { ok: true });
  if (req.method !== "POST") return respond(origin, { error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return respond(origin, { error: "server_not_configured" }, 503);

  const auth = req.headers.get("Authorization") ?? "";
  const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!jwt) return respond(origin, { error: "authentication_required" }, 401);
  const { data: authData, error: authError } = await admin.auth.getUser(jwt);
  if (authError || !authData.user) return respond(origin, { error: "invalid_session" }, 401);

  let body: { days?: number };
  try { body = await req.json(); } catch { return respond(origin, { error: "invalid_json" }, 400); }
  const days = [7, 28, 90].includes(Number(body.days)) ? Number(body.days) : 28;
  const sinceDate = new Date();
  sinceDate.setUTCDate(sinceDate.getUTCDate() - days);
  const since = Math.floor(sinceDate.getTime() / 1000);
  const until = Math.floor(Date.now() / 1000);
  const userId = authData.user.id;

  const { data: accounts, error: accountsError } = await admin.from("social_accounts")
    .select("id,external_account_id,display_name")
    .eq("user_id", userId)
    .eq("provider", "meta")
    .eq("account_kind", "page")
    .eq("connection_status", "connected");

  if (accountsError) return respond(origin, { error: "accounts_lookup_failed" }, 500);
  if (!accounts?.length) return respond(origin, { days, pages: [], summary: emptySummary(), message: "no_connected_pages" });

  const pages = [];
  for (const account of accounts) {
    const { data: credential, error: credentialError } = await admin.from("meta_page_credentials")
      .select("page_access_token,tasks")
      .eq("social_account_id", account.id)
      .eq("user_id", userId)
      .maybeSingle();

    if (credentialError || !credential?.page_access_token) {
      pages.push({ id: account.id, name: account.display_name, status: "credential_missing" });
      continue;
    }
    const tasks = Array.isArray(credential.tasks) ? credential.tasks : [];
    if (!tasks.includes("ANALYZE")) {
      pages.push({ id: account.id, name: account.display_name, status: "analyze_task_required" });
      continue;
    }

    const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${account.external_account_id}/insights`);
    url.searchParams.set("metric", "page_post_engagements,page_daily_follows,page_daily_unfollows_unique");
    url.searchParams.set("period", "day");
    url.searchParams.set("since", String(since));
    url.searchParams.set("until", String(until));

    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${credential.page_access_token}` },
      });
      const payload = await response.json();
      if (!response.ok || payload.error) {
        const code = Number(payload.error?.code);
        const status = code === 190 ? "token_expired"
          : code === 200 ? "read_insights_permission_required"
          : code === 100 || code === 3001 ? "metric_unavailable"
          : "meta_api_error";
        pages.push({ id: account.id, name: account.display_name, status });
        continue;
      }

      const metrics: Record<string, { total: number; values: { value: number; end_time: string }[] }> = {};
      for (const item of Array.isArray(payload.data) ? payload.data : []) {
        const values = (Array.isArray(item.values) ? item.values : []).map((point: { value?: unknown; end_time?: string }) => ({
          value: typeof point.value === "number" ? point.value : Number(point.value ?? 0) || 0,
          end_time: point.end_time ?? "",
        }));
        metrics[item.name] = {
          total: values.reduce((sum, point) => sum + point.value, 0),
          values,
        };
      }
      pages.push({ id: account.id, name: account.display_name, status: "ok", metrics });
    } catch {
      pages.push({ id: account.id, name: account.display_name, status: "network_error" });
    }
  }

  const summary = emptySummary();
  for (const page of pages) {
    if (page.status !== "ok" || !("metrics" in page)) continue;
    const metrics = page.metrics as Record<string, { total: number }>;
    summary.post_engagements += metrics.page_post_engagements?.total ?? 0;
    summary.new_follows += metrics.page_daily_follows?.total ?? 0;
    summary.unfollows += metrics.page_daily_unfollows_unique?.total ?? 0;
  }
  return respond(origin, { days, pages, summary, generated_at: new Date().toISOString() });
});

function emptySummary() {
  return { post_engagements: 0, new_follows: 0, unfollows: 0 };
}
