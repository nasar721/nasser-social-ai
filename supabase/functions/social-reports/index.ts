import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
const SERVICE_KEY = (() => {
  try {
    const value = secretMap ? JSON.parse(secretMap).default : undefined;
    return value ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  } catch {
    return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  }
})();
const ALLOWED_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "https://nasser-social-ai-git-feat-reports-and-adkar-rec-616f49-nasar721.vercel.app",
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function respond(req: Request, body: unknown, status = 200) {
  const origin = req.headers.get("Origin") ?? "";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...(ALLOWED_ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return respond(req, { error: "origin_not_allowed" }, 403);
  if (req.method === "OPTIONS") return respond(req, { ok: true });
  if (req.method !== "POST") return respond(req, { error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return respond(req, { error: "server_not_configured" }, 503);

  const authorization = req.headers.get("Authorization") ?? "";
  const jwt = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!jwt) return respond(req, { error: "authentication_required" }, 401);
  const { data: auth, error: authError } = await admin.auth.getUser(jwt);
  if (authError || !auth.user) return respond(req, { error: "invalid_session" }, 401);

  const userId = auth.user.id;
  const [meta, facebook, xQueue, xSettings, mastodon] = await Promise.all([
    admin.from("meta_adkar_publish_log")
      .select("id,status,created_at,published_at,http_status,error_code,provider_post_id,permalink")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    admin.from("facebook_adkar_publish_log")
      .select("id,status,created_at,published_at,error_code,provider_post_id")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    admin.from("x_adkar_queue")
      .select("id,status,scheduled_at,published_at,http_status,error_code,provider_post_id,permalink")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    admin.from("x_adkar_automation_settings")
      .select("enabled,schedule_time,timezone,last_scheduled_date,paused_reason,updated_at")
      .eq("user_id", userId).maybeSingle(),
    admin.rpc("get_mastodon_adkar_report", { p_user_id: userId }),
  ]);

  const errors = {
    meta: !!meta.error,
    facebook: !!facebook.error,
    x: !!xQueue.error || !!xSettings.error,
    mastodon: !!mastodon.error,
  };
  return respond(req, {
    generated_at: new Date().toISOString(),
    meta: meta.data ?? [],
    facebook: facebook.data ?? [],
    x: { settings: xSettings.data ?? null, recent: xQueue.data ?? [] },
    mastodon: mastodon.data ?? null,
    errors,
  });
});
