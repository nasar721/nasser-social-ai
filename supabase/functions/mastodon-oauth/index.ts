import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
const SERVICE_KEY = secretMap
  ? JSON.parse(secretMap)["default"]
  : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const CLIENT_ID = Deno.env.get("MASTODON_CLIENT_ID");
const CLIENT_SECRET = Deno.env.get("MASTODON_CLIENT_SECRET");
const REDIRECT_URI = Deno.env.get("MASTODON_REDIRECT_URI") ??
  `${SUPABASE_URL}/functions/v1/mastodon-oauth/callback`;
const SCOPES = "read:accounts read:statuses read:notifications write:statuses";

const admin = createClient(SUPABASE_URL, SERVICE_KEY ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ALLOWED_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "http://localhost:5173",
  "http://localhost:3000",
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);

const allowedInstances = new Set(
  (Deno.env.get("MASTODON_ALLOWED_INSTANCES") ?? "mastodon.social")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
);

function corsHeadersFor(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = ALLOWED_ORIGINS.has(origin);
  return {
    ...(allowed ? { "Access-Control-Allow-Origin": origin } : {}),
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function json(req: Request, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeadersFor(req), "Content-Type": "application/json; charset=utf-8" },
  });
}

function html(message: string, status = 200) {
  const safe = message.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return new Response(
    `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nasser Social AI</title><body style="font-family:system-ui;max-width:620px;margin:12vh auto;padding:24px;line-height:1.8"><h2>Nasser Social AI</h2><p>${safe}</p><p>يمكنك العودة إلى التطبيق وإغلاق هذه الصفحة.</p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

async function derivePkceVerifier(state: string) {
  if (!CLIENT_SECRET) throw new Error("mastodon_oauth_not_configured");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(CLIENT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(state));
  return base64Url(new Uint8Array(signature));
}

async function pkceChallenge(verifier: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

async function requireUser(req: Request) {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

function validInstance(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    return u.protocol === "https:" && !u.username && !u.password &&
      !u.port && u.pathname === "/" && !u.search && !u.hash &&
      /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host) &&
      !host.includes("..") && allowedInstances.has(host);
  } catch {
    return false;
  }
}

async function instanceFetch(instanceUrl: string, path: string, init: RequestInit = {}) {
  if (!validInstance(instanceUrl)) throw new Error("mastodon_instance_not_allowed");
  const base = new URL(instanceUrl);
  const target = new URL(path, base);
  if (target.origin !== base.origin) throw new Error("mastodon_instance_origin_mismatch");
  return await fetch(target, { ...init, redirect: "error" });
}

async function callback(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const providerError = url.searchParams.get("error");
  if (providerError) return html("تم إلغاء تفويض Mastodon أو رفضه.");
  if (!code || !state || !CLIENT_ID || !CLIENT_SECRET || !SERVICE_KEY) {
    return html("تعذر إكمال الربط: إعدادات OAuth غير مكتملة أو أن التفويض غير صالح.", 400);
  }

  const stateHash = await sha256(state);
  // Atomic delete-and-return makes the state single-use even for concurrent callbacks.
  const { data: stateRow, error: stateError } = await admin
    .from("mastodon_oauth_states")
    .delete()
    .eq("state_hash", stateHash)
    .gt("expires_at", new Date().toISOString())
    .select("user_id, instance_url, expires_at")
    .maybeSingle();

  if (stateError || !stateRow) return html("انتهت صلاحية جلسة الربط أو سبق استخدامها. ابدأ الربط من التطبيق مجددًا.", 400);

  const tokenResponse = await instanceFetch(stateRow.instance_url, "/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      code_verifier: await derivePkceVerifier(state),
      scope: SCOPES,
    }),
  });
  if (!tokenResponse.ok) return html("رفض Mastodon إتمام التفويض. تحقق من عنوان الرجوع وصلاحيات التطبيق ثم أعد المحاولة.", 400);

  const tokenData = await tokenResponse.json();
  if (typeof tokenData.access_token !== "string" || !tokenData.access_token) {
    return html("لم يُرجع Mastodon رمز وصول صالحًا.", 502);
  }

  const profileResponse = await instanceFetch(stateRow.instance_url, "/api/v1/accounts/verify_credentials", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!profileResponse.ok) return html("تم التفويض لكن تعذر التحقق من الحساب لدى Mastodon.", 502);

  const profile = await profileResponse.json();
  const userId = stateRow.user_id as string;
  const externalId = String(profile.id);
  const displayName = String(profile.display_name || profile.username || "Mastodon");
  const { data: existing } = await admin.from("social_accounts")
    .select("id")
    .eq("user_id", userId)
    .eq("provider", "mastodon")
    .eq("external_account_id", externalId)
    .maybeSingle();

  let accountId = existing?.id as string | undefined;
  if (accountId) {
    const { error } = await admin.from("social_accounts").update({
      display_name: displayName,
      connection_status: "connected",
      connected_at: new Date().toISOString(),
    }).eq("id", accountId).eq("user_id", userId);
    if (error) return html("تعذر حفظ حالة الحساب في قاعدة البيانات.", 500);
  } else {
    const { data, error } = await admin.from("social_accounts").insert({
      user_id: userId,
      provider: "mastodon",
      external_account_id: externalId,
      display_name: displayName,
      account_kind: "personal",
      connection_status: "connected",
      connected_at: new Date().toISOString(),
    }).select("id").single();
    if (error || !data) return html("تعذر إنشاء سجل الحساب في قاعدة البيانات.", 500);
    accountId = data.id;
  }

  const { error: credentialError } = await admin.from("mastodon_credentials").upsert({
    social_account_id: accountId,
    user_id: userId,
    instance_url: stateRow.instance_url,
    access_token: tokenData.access_token,
    scopes: SCOPES.split(" "),
    updated_at: new Date().toISOString(),
  });
  if (credentialError) return html("تم التحقق من الحساب لكن تعذر حفظ بيانات الاتصال الآمنة.", 500);

  return html(`تم ربط حساب Mastodon بنجاح: @${String(profile.acct || profile.username || "account")}.`);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });

  const url = new URL(req.url);
  if (url.pathname.endsWith("/callback") && req.method === "GET") {
    return await callback(req);
  }

  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  if (!SERVICE_KEY) return json(req, { error: "server_not_configured" }, 503);

  const user = await requireUser(req);
  if (!user) return json(req, { error: "unauthorized" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(req, { error: "invalid_json" }, 400); }

  if (body.action === "start") {
    if (!CLIENT_ID || !CLIENT_SECRET) return json(req, { error: "mastodon_oauth_not_configured" }, 503);
    const instance = body.instance_url ?? "https://mastodon.social";
    if (!validInstance(instance)) return json(req, { error: "invalid_instance_url" }, 400);

    const state = crypto.randomUUID() + crypto.randomUUID();
    const { error } = await admin.from("mastodon_oauth_states").insert({
      state_hash: await sha256(state),
      user_id: user.id,
      instance_url: instance,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (error) return json(req, { error: "could_not_create_oauth_state" }, 500);

    const verifier = await derivePkceVerifier(state);
    const challenge = await pkceChallenge(verifier);
    const authorize = new URL(`${instance}/oauth/authorize`);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: SCOPES,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    return json(req, { authorization_url: authorize.toString() });
  }

  if (body.action === "status") {
    const { data, error } = await admin.from("social_accounts")
      .select("id, display_name, external_account_id, connection_status, connected_at")
      .eq("user_id", user.id)
      .eq("provider", "mastodon");
    if (error) return json(req, { error: "status_unavailable" }, 500);
    return json(req, { accounts: data ?? [] });
  }

  if (body.action === "profile") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    if (!accountId) return json(req, { error: "account_id_required" }, 400);

    const { data: account, error: accountError } = await admin.from("social_accounts")
      .select("id, external_account_id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "mastodon")
      .eq("connection_status", "connected").maybeSingle();
    if (accountError || !account) return json(req, { error: "account_not_found" }, 404);

    const { data: credential, error: credentialError } = await admin.from("mastodon_credentials")
      .select("instance_url, access_token")
      .eq("social_account_id", accountId).eq("user_id", user.id).maybeSingle();
    if (credentialError || !credential) return json(req, { error: "credentials_not_found" }, 404);

    const response = await instanceFetch(credential.instance_url, "/api/v1/accounts/verify_credentials", {
      headers: { Authorization: `Bearer ${credential.access_token}` },
    });
    if (!response.ok) return json(req, { error: "mastodon_profile_unavailable" }, 502);
    const profile = await response.json();
    return json(req, { profile: {
      id: String(profile.id),
      username: String(profile.username ?? ""),
      acct: String(profile.acct ?? profile.username ?? ""),
      display_name: String(profile.display_name || profile.username || "Mastodon"),
      avatar: typeof profile.avatar === "string" ? profile.avatar : null,
      avatar_static: typeof profile.avatar_static === "string" ? profile.avatar_static : null,
      url: typeof profile.url === "string" ? profile.url : null,
    }});
  }

  if (["statuses", "notifications", "publish"].includes(String(body.action))) {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    if (!accountId) return json(req, { error: "account_id_required" }, 400);
    const { data: account } = await admin.from("social_accounts")
      .select("id, external_account_id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "mastodon")
      .eq("connection_status", "connected").maybeSingle();
    if (!account) return json(req, { error: "account_not_found" }, 404);
    const { data: credential } = await admin.from("mastodon_credentials")
      .select("instance_url, access_token, scopes").eq("social_account_id", accountId)
      .eq("user_id", user.id).maybeSingle();
    if (!credential) return json(req, { error: "credentials_not_found" }, 404);
    if (body.action === "notifications" &&
      !(Array.isArray(credential.scopes) && credential.scopes.includes("read:notifications"))) {
      return json(req, { error: "notification_scope_missing", required_scope: "read:notifications" }, 403);
    }

    const headers = { Authorization: `Bearer ${credential.access_token}` };
    if (body.action === "publish") {
      const statusText = typeof body.status === "string" ? body.status.trim() : "";
      if (!statusText || statusText.length > 5000) return json(req, { error: "invalid_status_text" }, 400);
      const published = await instanceFetch(credential.instance_url, "/api/v1/statuses", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          status: statusText,
          visibility: ["unlisted", "private", "direct", "public"].includes(body.visibility)
            ? body.visibility
            : "unlisted"
        }),
      });
      const result = await published.json().catch(() => ({}));
      if (!published.ok) return json(req, { error: "publish_failed", details: result?.error ?? "Mastodon rejected the post" }, 502);
      return json(req, { success: true, status: {
        id: String(result.id), url: typeof result.url === "string" ? result.url : null,
        content: typeof result.content === "string" ? result.content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : statusText,
        created_at: result.created_at ?? null
      }});
    }

    const endpoint = body.action === "statuses"
      ? `/api/v1/accounts/${encodeURIComponent(account.external_account_id)}/statuses?limit=10&exclude_reblogs=true`
      : "/api/v1/notifications?limit=10";
    const response = await instanceFetch(credential.instance_url, endpoint, { headers });
    const result = await response.json().catch(() => []);
    if (!response.ok || !Array.isArray(result)) return json(req, { error: "mastodon_read_failed" }, 502);
    if (body.action === "statuses") return json(req, { statuses: result.map((item: any) => ({
      id: String(item.id), content: String(item.content ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      created_at: item.created_at ?? null, url: item.url ?? null,
      replies_count: Number(item.replies_count ?? 0), favourites_count: Number(item.favourites_count ?? 0),
      reblogs_count: Number(item.reblogs_count ?? 0)
    }))});
    return json(req, { notifications: result.map((item: any) => ({
      id: String(item.id), type: String(item.type ?? "unknown"), created_at: item.created_at ?? null,
      account: { acct: String(item.account?.acct ?? ""), display_name: String(item.account?.display_name || item.account?.username || "") },
      status: item.status ? {
        content: String(item.status.content ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
        url: item.status.url ?? null
      } : null
    }))});
  }

  if (body.action === "disconnect") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    if (!accountId) return json(req, { error: "account_id_required" }, 400);
    const { data: account } = await admin.from("social_accounts")
      .select("id, external_account_id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "mastodon").maybeSingle();
    if (!account) return json(req, { error: "account_not_found" }, 404);

    const { data: credential } = await admin.from("mastodon_credentials")
      .select("instance_url, access_token").eq("social_account_id", accountId).maybeSingle();
    if (credential) {
      await instanceFetch(credential.instance_url, "/oauth/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: CLIENT_ID ?? "", client_secret: CLIENT_SECRET ?? "", token: credential.access_token }),
      }).catch(() => undefined);
    }
    await admin.from("mastodon_credentials").delete().eq("social_account_id", accountId);
    await admin.from("social_accounts").update({ connection_status: "disconnected" })
      .eq("id", accountId).eq("user_id", user.id);
    return json(req, { success: true });
  }

  return json(req, { error: "unknown_action" }, 400);
});
