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
const SCOPES = "read:accounts read:statuses read:notifications write:statuses write:media";

const admin = createClient(SUPABASE_URL, SERVICE_KEY ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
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
    return u.protocol === "https:" && !u.username && !u.password &&
      u.pathname === "/" && !u.search && !u.hash &&
      /^[a-z0-9.-]+$/i.test(u.hostname);
  } catch {
    return false;
  }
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
  const { data: stateRow, error: stateError } = await admin
    .from("mastodon_oauth_states")
    .select("user_id, instance_url, expires_at")
    .eq("state_hash", stateHash)
    .maybeSingle();

  if (stateError || !stateRow) return html("انتهت صلاحية جلسة الربط أو سبق استخدامها. ابدأ الربط من التطبيق مجددًا.", 400);

  // Consume the one-time state before exchanging the authorization code.
  await admin.from("mastodon_oauth_states").delete().eq("state_hash", stateHash);
  if (new Date(stateRow.expires_at).getTime() < Date.now()) {
    return html("انتهت صلاحية جلسة الربط. ابدأ الربط من التطبيق مجددًا.", 400);
  }

  const tokenResponse = await fetch(`${stateRow.instance_url}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      scope: SCOPES,
    }),
  });
  if (!tokenResponse.ok) return html("رفض Mastodon إتمام التفويض. تحقق من عنوان الرجوع وصلاحيات التطبيق ثم أعد المحاولة.", 400);

  const tokenData = await tokenResponse.json();
  if (typeof tokenData.access_token !== "string" || !tokenData.access_token) {
    return html("لم يُرجع Mastodon رمز وصول صالحًا.", 502);
  }

  const profileResponse = await fetch(`${stateRow.instance_url}/api/v1/accounts/verify_credentials`, {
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
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  if (url.pathname.endsWith("/callback") && req.method === "GET") {
    return await callback(req);
  }

  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!SERVICE_KEY) return json({ error: "server_not_configured" }, 503);

  const user = await requireUser(req);
  if (!user) return json({ error: "unauthorized" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  if (body.action === "start") {
    if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: "mastodon_oauth_not_configured" }, 503);
    const instance = body.instance_url ?? "https://mastodon.social";
    if (!validInstance(instance)) return json({ error: "invalid_instance_url" }, 400);

    const state = crypto.randomUUID() + crypto.randomUUID();
    const { error } = await admin.from("mastodon_oauth_states").insert({
      state_hash: await sha256(state),
      user_id: user.id,
      instance_url: instance,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (error) return json({ error: "could_not_create_oauth_state" }, 500);

    const authorize = new URL(`${instance}/oauth/authorize`);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: SCOPES,
      state,
    }).toString();
    return json({ authorization_url: authorize.toString() });
  }

  if (body.action === "status") {
    const { data, error } = await admin.from("social_accounts")
      .select("id, display_name, external_account_id, connection_status, connected_at")
      .eq("user_id", user.id)
      .eq("provider", "mastodon");
    if (error) return json({ error: "status_unavailable" }, 500);
    return json({ accounts: data ?? [] });
  }

  if (body.action === "profile") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    if (!accountId) return json({ error: "account_id_required" }, 400);

    const { data: account, error: accountError } = await admin.from("social_accounts")
      .select("id, external_account_id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "mastodon")
      .eq("connection_status", "connected").maybeSingle();
    if (accountError || !account) return json({ error: "account_not_found" }, 404);

    const { data: credential, error: credentialError } = await admin.from("mastodon_credentials")
      .select("instance_url, access_token")
      .eq("social_account_id", accountId).eq("user_id", user.id).maybeSingle();
    if (credentialError || !credential) return json({ error: "credentials_not_found" }, 404);

    const response = await fetch(`${credential.instance_url}/api/v1/accounts/verify_credentials`, {
      headers: { Authorization: `Bearer ${credential.access_token}` },
    });
    if (!response.ok) return json({ error: "mastodon_profile_unavailable" }, 502);
    const profile = await response.json();
    return json({ profile: {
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
    if (!accountId) return json({ error: "account_id_required" }, 400);
    const { data: account } = await admin.from("social_accounts")
      .select("id, external_account_id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "mastodon")
      .eq("connection_status", "connected").maybeSingle();
    if (!account) return json({ error: "account_not_found" }, 404);
    const { data: credential } = await admin.from("mastodon_credentials")
      .select("instance_url, access_token, scopes").eq("social_account_id", accountId)
      .eq("user_id", user.id).maybeSingle();
    if (!credential) return json({ error: "credentials_not_found" }, 404);
    if (body.action === "notifications" &&
      !(Array.isArray(credential.scopes) && credential.scopes.includes("read:notifications"))) {
      return json({ error: "notification_scope_missing", required_scope: "read:notifications" }, 403);
    }

    const headers = { Authorization: `Bearer ${credential.access_token}` };
    if (body.action === "publish") {
      const statusText = typeof body.status === "string" ? body.status.trim() : "";
      if (!statusText || statusText.length > 5000) return json({ error: "invalid_status_text" }, 400);
      const published = await fetch(`${credential.instance_url}/api/v1/statuses`, {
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
      if (!published.ok) return json({ error: "publish_failed", details: result?.error ?? "Mastodon rejected the post" }, 502);
      return json({ success: true, status: {
        id: String(result.id), url: typeof result.url === "string" ? result.url : null,
        content: typeof result.content === "string" ? result.content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : statusText,
        created_at: result.created_at ?? null
      }});
    }

    const endpoint = body.action === "statuses"
      ? `/api/v1/accounts/${encodeURIComponent(account.external_account_id)}/statuses?limit=10&exclude_reblogs=true`
      : "/api/v1/notifications?limit=10";
    const response = await fetch(`${credential.instance_url}${endpoint}`, { headers });
    const result = await response.json().catch(() => []);
    if (!response.ok || !Array.isArray(result)) return json({ error: "mastodon_read_failed" }, 502);
    if (body.action === "statuses") return json({ statuses: result.map((item: any) => ({
      id: String(item.id), content: String(item.content ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      created_at: item.created_at ?? null, url: item.url ?? null,
      replies_count: Number(item.replies_count ?? 0), favourites_count: Number(item.favourites_count ?? 0),
      reblogs_count: Number(item.reblogs_count ?? 0)
    }))});
    return json({ notifications: result.map((item: any) => ({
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
    if (!accountId) return json({ error: "account_id_required" }, 400);
    const { data: account } = await admin.from("social_accounts")
      .select("id, external_account_id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "mastodon").maybeSingle();
    if (!account) return json({ error: "account_not_found" }, 404);

    const { data: credential } = await admin.from("mastodon_credentials")
      .select("instance_url, access_token").eq("social_account_id", accountId).maybeSingle();
    if (credential) {
      await fetch(`${credential.instance_url}/oauth/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: CLIENT_ID ?? "", client_secret: CLIENT_SECRET ?? "", token: credential.access_token }),
      }).catch(() => undefined);
    }
    await admin.from("mastodon_credentials").delete().eq("social_account_id", accountId);
    await admin.from("social_accounts").update({ connection_status: "disconnected" })
      .eq("id", accountId).eq("user_id", user.id);
    return json({ success: true });
  }

  return json({ error: "unknown_action" }, 400);
});
