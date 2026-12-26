import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
const SERVICE_KEY = secretMap ? JSON.parse(secretMap)["default"] : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const CLIENT_ID = Deno.env.get("X_CLIENT_ID");
const CLIENT_SECRET = Deno.env.get("X_CLIENT_SECRET");
const REDIRECT_URI = Deno.env.get("X_REDIRECT_URI") ?? `${SUPABASE_URL}/functions/v1/x-oauth/callback`;
const SCOPES = "tweet.read tweet.write users.read offline.access";
const APP_URL = "https://nasser-social-ai.vercel.app";

const admin = createClient(SUPABASE_URL, SERVICE_KEY ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
const ALLOWED_ORIGINS = new Set([
  APP_URL,
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);
const corsHeaders = {
  "Access-Control-Allow-Origin": APP_URL,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" } });
}
function html(message: string, status = 200) {
  const safe = message.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nasser Social AI</title><body style="font-family:system-ui;max-width:620px;margin:12vh auto;padding:24px;line-height:1.8"><h2>Nasser Social AI</h2><p>${safe}</p><p><a href="${APP_URL}">العودة إلى التطبيق</a></p></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
async function digest(value: string) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return new Uint8Array(hash);
}
function base64url(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
async function sha256Hex(value: string) {
  return [...await digest(value)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
async function requireUser(req: Request) {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data.user ? null : data.user;
}
function basicAuth() {
  return "Basic " + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`);
}
async function tokenRequest(params: URLSearchParams) {
  return await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basicAuth() },
    body: params,
  });
}
async function callback(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("error")) return html("تم إلغاء تفويض X أو رفضه.");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || !CLIENT_ID || !CLIENT_SECRET || !SERVICE_KEY) { console.error("x-oauth callback: incomplete configuration or callback parameters", { hasCode: !!code, hasState: !!state, hasClientId: !!CLIENT_ID, hasClientSecret: !!CLIENT_SECRET, hasServiceKey: !!SERVICE_KEY }); return html("تعذر إكمال الربط: إعدادات OAuth غير مكتملة أو أن التفويض غير صالح.", 400); }

  const stateHash = await sha256Hex(state);
  const { data: row, error } = await admin.from("x_oauth_states").select("user_id,code_verifier,expires_at").eq("state_hash", stateHash).maybeSingle();
  if (error || !row) return html("انتهت صلاحية جلسة الربط أو سبق استخدامها. ابدأ الربط من التطبيق مجددًا.", 400);
  await admin.from("x_oauth_states").delete().eq("state_hash", stateHash);
  if (new Date(row.expires_at).getTime() < Date.now()) return html("انتهت صلاحية جلسة الربط. ابدأ الربط من التطبيق مجددًا.", 400);

  const tokenResponse = await tokenRequest(new URLSearchParams({
    grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI,
    code_verifier: row.code_verifier, client_id: CLIENT_ID,
  }));
  if (!tokenResponse.ok) return html("رفضت X إتمام التفويض. تحقق من عنوان الرجوع ونوع تطبيق OAuth 2.0 ثم أعد المحاولة.", 400);
  const tokenData = await tokenResponse.json();
  if (typeof tokenData.access_token !== "string" || !tokenData.access_token) return html("لم تُرجع X رمز وصول صالحًا.", 502);
  const granted = typeof tokenData.scope === "string" ? tokenData.scope.split(" ") : [];
  if (!["tweet.read", "tweet.write", "users.read", "offline.access"].every(scope => granted.includes(scope))) return html("لم تُمنح جميع صلاحيات النشر المطلوبة. أعد التفويض بالصلاحيات المطلوبة.", 403);

  const profileResponse = await fetch("https://api.x.com/2/users/me?user.fields=profile_image_url,description", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!profileResponse.ok) return html("تم التفويض لكن تعذر التحقق من هوية حساب X.", 502);
  const profileData = await profileResponse.json();
  const profile = profileData?.data;
  if (!profile?.id) return html("لم تُرجع X بيانات حساب صالحة.", 502);

  const userId = row.user_id as string;
  const externalId = String(profile.id);
  const displayName = String(profile.name || profile.username || "X");
  const { data: existing } = await admin.from("social_accounts").select("id")
    .eq("user_id", userId).eq("provider", "x").eq("external_account_id", externalId).maybeSingle();
  let accountId = existing?.id as string | undefined;
  if (accountId) {
    const { error: updateError } = await admin.from("social_accounts").update({
      display_name: displayName, profile_image_url: profile.profile_image_url ?? null, connection_status: "connected", connected_at: new Date().toISOString(),
    }).eq("id", accountId).eq("user_id", userId);
    if (updateError) return html("تعذر حفظ حالة الحساب في قاعدة البيانات.", 500);
  } else {
    const { data, error: insertError } = await admin.from("social_accounts").insert({
      user_id: userId, provider: "x", external_account_id: externalId, display_name: displayName,
      profile_image_url: profile.profile_image_url ?? null, account_kind: "personal", connection_status: "connected", connected_at: new Date().toISOString(),
    }).select("id").single();
    if (insertError || !data) return html("تعذر إنشاء سجل الحساب في قاعدة البيانات.", 500);
    accountId = data.id;
  }
  const { error: credentialError } = await admin.from("x_credentials").upsert({
    social_account_id: accountId, user_id: userId, access_token: tokenData.access_token,
    refresh_token: tokenData.refresh_token ?? null,
    token_expires_at: tokenData.expires_in ? new Date(Date.now() + Number(tokenData.expires_in) * 1000).toISOString() : null,
    scopes: granted, updated_at: new Date().toISOString(),
  });
  if (credentialError) return html("تم التحقق من حساب X لكن تعذر حفظ بيانات الاتصال الآمنة.", 500);
  const appReturnUrl = "com.nasar721.nassersocialai://auth/callback?provider=x&connected=1";
  const safeUsername = String(profile.username || "account").replace(/[^a-zA-Z0-9_]/g, "");
  return new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nasser Social AI</title><body style="font-family:system-ui;max-width:620px;margin:12vh auto;padding:24px;line-height:1.8"><h2>Nasser Social AI</h2><p>تم ربط حساب X بنجاح: @${safeUsername}.</p><p>جارٍ إعادتك إلى التطبيق...</p><p><a href="${appReturnUrl}">العودة إلى التطبيق</a></p><script>setTimeout(()=>{location.href=${JSON.stringify(appReturnUrl)}},700)</script></body></html>`, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function getCredential(accountId: string, userId: string) {
  const { data: account } = await admin.from("social_accounts").select("id,external_account_id,display_name")
    .eq("id", accountId).eq("user_id", userId).eq("provider", "x").eq("connection_status", "connected").maybeSingle();
  if (!account) return { error: "account_not_found" as const };
  const { data: credential, error } = await admin.from("x_credentials").select("*")
    .eq("social_account_id", accountId).eq("user_id", userId).maybeSingle();
  if (error || !credential) return { error: "credentials_not_found" as const };
  if (credential.token_expires_at && new Date(credential.token_expires_at).getTime() < Date.now() + 60_000) {
    if (!credential.refresh_token || !CLIENT_ID || !CLIENT_SECRET) return { error: "token_expired" as const };
    const response = await tokenRequest(new URLSearchParams({ grant_type: "refresh_token", refresh_token: credential.refresh_token, client_id: CLIENT_ID }));
    if (!response.ok) return { error: "token_expired" as const };
    const refreshed = await response.json();
    if (typeof refreshed.access_token !== "string" || !refreshed.access_token) return { error: "credential_refresh_failed" as const };
    const { error: updateError } = await admin.from("x_credentials").update({
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token ?? credential.refresh_token,
      token_expires_at: refreshed.expires_in ? new Date(Date.now() + Number(refreshed.expires_in) * 1000).toISOString() : null,
      scopes: typeof refreshed.scope === "string" ? refreshed.scope.split(" ") : credential.scopes,
      updated_at: new Date().toISOString(),
    }).eq("social_account_id", accountId).eq("user_id", userId);
    if (updateError) return { error: "credential_refresh_failed" as const };
    return { account, credential: {
      ...credential,
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token ?? credential.refresh_token,
      token_expires_at: refreshed.expires_in ? new Date(Date.now() + Number(refreshed.expires_in) * 1000).toISOString() : null,
      scopes: typeof refreshed.scope === "string" ? refreshed.scope.split(" ") : credential.scopes,
    } };
  }
  return { account, credential };
}


function adenDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Aden", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

async function pauseAutomation(accountId: string, userId: string, reason: string) {
  await admin.from("x_adkar_automation_settings").update({
    enabled: false, paused_reason: reason, updated_at: new Date().toISOString(),
  }).eq("social_account_id", accountId).eq("user_id", userId);
}

async function runScheduledAutomation() {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const { data: staleRows } = await admin.from("x_adkar_queue")
    .select("id,social_account_id,user_id")
    .eq("status", "processing").lt("created_at", staleBefore).limit(50);
  for (const row of staleRows ?? []) {
    await admin.from("x_adkar_queue").update({
      status: "ambiguous", error_code: "stale_processing_result_unknown",
    }).eq("id", row.id).eq("status", "processing");
    await pauseAutomation(row.social_account_id, row.user_id, "ambiguous_publish_result");
  }

  const { data: settings, error } = await admin.from("x_adkar_automation_settings")
    .select("social_account_id,user_id,schedule_time,timezone,last_scheduled_date")
    .eq("enabled", true).limit(50);
  if (error) return json({ error: "automation_settings_unavailable" }, 500);

  let published = 0;
  let skipped = 0;
  let paused = 0;
  for (const setting of settings ?? []) {
    const local = adenDateParts();
    if (local.time < String(setting.schedule_time).slice(0, 5)) { skipped++; continue; }
    if (setting.last_scheduled_date === local.date) { skipped++; continue; }

    const { data: account } = await admin.from("social_accounts")
      .select("id,connection_status")
      .eq("id", setting.social_account_id).eq("user_id", setting.user_id)
      .eq("provider", "x").maybeSingle();
    if (!account || account.connection_status !== "connected") {
      await pauseAutomation(setting.social_account_id, setting.user_id, "x_account_disconnected");
      paused++; continue;
    }

    const { data: pick, error: pickError } = await admin.rpc("x_adkar_pick", {
      p_account_id: setting.social_account_id,
    }).maybeSingle();
    if (pickError || !pick?.content) {
      await pauseAutomation(setting.social_account_id, setting.user_id, "no_unused_adkar_available");
      paused++; continue;
    }

    // Keep the source dhikr verbatim; add only a short neutral heading for X.
    const postText = `ذكر اليوم\n\n${String(pick.content).trim()}`;
    if (postText.length > 280) {
      await pauseAutomation(setting.social_account_id, setting.user_id, "content_exceeds_x_limit");
      paused++; continue;
    }
    const contentHash = await sha256Hex(postText);
    const { data: queued, error: queueError } = await admin.from("x_adkar_queue").insert({
      social_account_id: setting.social_account_id,
      user_id: setting.user_id,
      scheduled_date: local.date,
      scheduled_at: now.toISOString(),
      category: String(pick.category ?? "adkar"),
      content: postText,
      content_hash: contentHash,
      status: "queued",
    }).select("id,idempotency_key,content").single();

    if (queueError || !queued) {
      if (queueError?.code === "23505") {
        await admin.from("x_adkar_automation_settings").update({
          last_scheduled_date: local.date, updated_at: now.toISOString(),
        }).eq("social_account_id", setting.social_account_id).eq("user_id", setting.user_id);
        skipped++;
        continue;
      }
      await pauseAutomation(setting.social_account_id, setting.user_id, "queue_reservation_failed");
      paused++; continue;
    }
    await admin.from("x_adkar_automation_settings").update({
      last_scheduled_date: local.date, updated_at: now.toISOString(),
    }).eq("social_account_id", setting.social_account_id).eq("user_id", setting.user_id);

    const { data: claim } = await admin.from("x_adkar_queue").update({ status: "processing" })
      .eq("id", queued.id).eq("status", "queued")
      .select("id").maybeSingle();
    if (!claim) { skipped++; continue; }

    const credentialResult = await getCredential(setting.social_account_id, setting.user_id);
    if ("error" in credentialResult) {
      await admin.from("x_adkar_queue").update({
        status: "failed", error_code: credentialResult.error,
      }).eq("id", queued.id);
      await pauseAutomation(setting.social_account_id, setting.user_id, credentialResult.error);
      paused++; continue;
    }
    const scopes = Array.isArray(credentialResult.credential.scopes) ? credentialResult.credential.scopes : [];
    if (!scopes.includes("tweet.write")) {
      await admin.from("x_adkar_queue").update({ status: "failed", error_code: "tweet_write_scope_missing" }).eq("id", queued.id);
      await pauseAutomation(setting.social_account_id, setting.user_id, "tweet_write_scope_missing");
      paused++; continue;
    }

    try {
      const response = await fetch("https://api.x.com/2/tweets", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${credentialResult.credential.access_token}`,
          "Content-Type": "application/json",
          // Reuse the same key for this queue item; ambiguous outcomes are never retried automatically.
          "Idempotency-Key": String(queued.idempotency_key),
        },
        body: JSON.stringify({ text: queued.content }),
        signal: AbortSignal.timeout(20_000),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && typeof payload?.data?.id === "string") {
        const postId = String(payload.data.id);
        const { error: saveError } = await admin.from("x_adkar_queue").update({
          status: "published", provider_post_id: postId,
          permalink: `https://x.com/i/status/${postId}`,
          http_status: response.status, published_at: new Date().toISOString(),
        }).eq("id", queued.id).eq("status", "processing");
        if (saveError) {
          await pauseAutomation(setting.social_account_id, setting.user_id, "publish_saved_uncertainly");
          paused++;
        } else published++;
        continue;
      }
      const ambiguous = response.status >= 500;
      const rawReason = [
        payload?.title,
        payload?.detail,
        ...(Array.isArray(payload?.errors) ? payload.errors.map((item: { message?: unknown }) => item?.message) : []),
      ].filter((value): value is string => typeof value === "string" && value.trim()).join(" ");
      const safeReason = rawReason
        .replace(/Bearer\\s+[A-Za-z0-9._~+\\/-]+=*/gi, "[redacted]")
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, "[redacted-email]")
        .replace(/[\\u0000-\\u001f\\u007f]/g, " ")
        .replace(/\\s+/g, " ")
        .trim()
        .slice(0, 180);
      await admin.from("x_adkar_queue").update({
        status: ambiguous ? "ambiguous" : "failed",
        http_status: response.status,
        error_code: `x_api_${response.status}${safeReason ? `: ${safeReason}` : ""}`,
      }).eq("id", queued.id).eq("status", "processing");
      await pauseAutomation(setting.social_account_id, setting.user_id,
        ambiguous ? "ambiguous_publish_result" : response.status === 429 ? "x_rate_limited" : "x_publish_failed");
      paused++;
    } catch {
      await admin.from("x_adkar_queue").update({
        status: "ambiguous", error_code: "network_result_unknown",
      }).eq("id", queued.id).eq("status", "processing");
      await pauseAutomation(setting.social_account_id, setting.user_id, "ambiguous_publish_result");
      paused++;
    }
  }
  return json({ success: true, published, skipped, paused });
}

async function handleRequest(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  if (url.pathname.endsWith("/callback") && req.method === "GET") return await callback(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!SERVICE_KEY) { console.error("x-oauth: missing Supabase server credential"); return json({ error: "server_not_configured", missing: ["SUPABASE_SERVICE_ROLE_KEY"] }, 503); }
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  if (body.action === "run_scheduled") {
    const cronSecret = req.headers.get("x-cron-secret") ?? "";
    if (!cronSecret) return json({ error: "unauthorized" }, 401);
    const { data: validSecret, error: secretError } = await admin.rpc("verify_x_adkar_cron_secret", {
      p_secret: cronSecret,
    });
    if (secretError || validSecret !== true) return json({ error: "unauthorized" }, 401);
    return await runScheduledAutomation();
  }

  const user = await requireUser(req);
  if (!user) return json({ error: "unauthorized" }, 401);

  if (body.action === "start") {
    const missing = [!CLIENT_ID && "X_CLIENT_ID", !CLIENT_SECRET && "X_CLIENT_SECRET"].filter(Boolean);
    if (missing.length) { console.error("x-oauth: OAuth configuration incomplete", { missing }); return json({ error: "x_oauth_not_configured", missing }, 503); }
    // Remove expired one-time OAuth sessions before creating a new one.
    const { error: cleanupError } = await admin.from("x_oauth_states")
      .delete().lt("expires_at", new Date().toISOString());
    if (cleanupError) {
      console.error("x-oauth: could not clean expired OAuth states");
      return json({ error: "could_not_cleanup_oauth_state" }, 500);
    }
    const state = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = base64url(await digest(verifier));
    const { error } = await admin.from("x_oauth_states").insert({
      state_hash: await sha256Hex(state), user_id: user.id, code_verifier: verifier,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (error) return json({ error: "could_not_create_oauth_state" }, 500);
    const authorize = new URL("https://x.com/i/oauth2/authorize");
    authorize.search = new URLSearchParams({
      response_type: "code", client_id: CLIENT_ID, redirect_uri: REDIRECT_URI,
      scope: SCOPES, state, code_challenge: challenge, code_challenge_method: "S256",
    }).toString();
    return json({ authorization_url: authorize.toString() });
  }

  if (body.action === "status") {
    const { data, error } = await admin.from("social_accounts")
      .select("id,display_name,external_account_id,profile_image_url,connection_status,connected_at")
      .eq("user_id", user.id).eq("provider", "x");
    if (error) return json({ error: "status_unavailable" }, 500);
    const accounts = data ?? [];
    // Older linked accounts have no cached avatar. Fetch it once and persist it.
    for (const account of accounts) {
      if (account.connection_status !== "connected" || account.profile_image_url) continue;
      const credentialResult = await getCredential(account.id, user.id);
      if (credentialResult.error) continue;
      const profileResponse = await fetch(
        "https://api.x.com/2/users/me?user.fields=profile_image_url,name",
        { headers: { Authorization: `Bearer ${credentialResult.credential.access_token}` } },
      );
      if (!profileResponse.ok) continue;
      const profileData = await profileResponse.json().catch(() => ({}));
      const profile = profileData?.data;
      if (!profile?.id || String(profile.id) !== account.external_account_id) continue;
      const imageUrl = typeof profile.profile_image_url === "string" ? profile.profile_image_url : null;
      const displayName = String(profile.name || account.display_name);
      const { error: updateError } = await admin.from("social_accounts").update({
        profile_image_url: imageUrl, display_name: displayName,
      }).eq("id", account.id).eq("user_id", user.id);
      if (!updateError) {
        account.profile_image_url = imageUrl;
        account.display_name = displayName;
      }
    }
    return json({ accounts });
  }

  if (body.action === "disconnect") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    if (!accountId) return json({ error: "account_id_required" }, 400);
    const { data: account } = await admin.from("social_accounts").select("id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "x").maybeSingle();
    if (!account) return json({ error: "account_not_found" }, 404);
    await admin.from("x_credentials").delete().eq("social_account_id", accountId).eq("user_id", user.id);
    const { error } = await admin.from("social_accounts").update({ connection_status: "disconnected" })
      .eq("id", accountId).eq("user_id", user.id);
    if (error) return json({ error: "disconnect_failed" }, 500);
    return json({ success: true });
  }


  if (body.action === "automation_status") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    if (!accountId) return json({ error: "account_id_required" }, 400);
    const { data: account } = await admin.from("social_accounts").select("id")
      .eq("id", accountId).eq("user_id", user.id).eq("provider", "x").maybeSingle();
    if (!account) return json({ error: "account_not_found" }, 404);
    const { data: setting } = await admin.from("x_adkar_automation_settings")
      .select("enabled,schedule_time,timezone,paused_reason,consent_at,last_scheduled_date")
      .eq("social_account_id", accountId).eq("user_id", user.id).maybeSingle();
    const { data: latest } = await admin.from("x_adkar_queue")
      .select("status,permalink,published_at,created_at,error_code")
      .eq("social_account_id", accountId).eq("user_id", user.id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    return json({ automation: setting ?? { enabled: false, schedule_time: "20:00:00", timezone: "Asia/Aden" }, latest });
  }

  if (body.action === "automation_enable") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    const scheduleTime = typeof body.schedule_time === "string" ? body.schedule_time : "20:00";
    if (!accountId || !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(scheduleTime)) {
      return json({ error: "invalid_automation_settings" }, 400);
    }
    const result = await getCredential(accountId, user.id);
    if ("error" in result) return json({ error: result.error }, 401);
    const scopes = Array.isArray(result.credential.scopes) ? result.credential.scopes : [];
    if (!scopes.includes("tweet.write") || !scopes.includes("offline.access")) {
      return json({ error: "required_scopes_missing" }, 403);
    }
    const { data: previousSetting } = await admin.from("x_adkar_automation_settings")
      .select("last_scheduled_date").eq("social_account_id", accountId).eq("user_id", user.id).maybeSingle();
    const localNow = adenDateParts();
    const lastScheduledDate = localNow.time >= scheduleTime
      ? localNow.date
      : previousSetting?.last_scheduled_date ?? null;
    const { error } = await admin.from("x_adkar_automation_settings").upsert({
      social_account_id: accountId, user_id: user.id, enabled: true,
      consent_at: new Date().toISOString(), schedule_time: scheduleTime,
      timezone: "Asia/Aden", last_scheduled_date: lastScheduledDate,
      paused_reason: null, updated_at: new Date().toISOString(),
    }, { onConflict: "social_account_id" });
    if (error) return json({ error: "automation_enable_failed" }, 500);
    return json({ success: true, enabled: true, schedule_time: scheduleTime, timezone: "Asia/Aden" });
  }

  if (body.action === "automation_pause") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    if (!accountId) return json({ error: "account_id_required" }, 400);
    const { error } = await admin.from("x_adkar_automation_settings").update({
      enabled: false, paused_reason: "user_paused", updated_at: new Date().toISOString(),
    }).eq("social_account_id", accountId).eq("user_id", user.id);
    if (error) return json({ error: "automation_pause_failed" }, 500);
    return json({ success: true, enabled: false });
  }

  if (body.action === "publish") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!accountId || !text || text.length > 4000) return json({ error: "invalid_post_text" }, 400);
    const result = await getCredential(accountId, user.id);
    if (result.error) return json({ error: result.error }, 401);
    const response = await fetch("https://api.x.com/2/tweets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${result.credential.access_token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({ text }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.data?.id) {
      return json({ error: response.status === 401 ? "token_expired" : "x_publish_failed", status: response.status }, response.status === 429 ? 429 : 502);
    }
    const postId = String(data.data.id);
    return json({ success: true, post_id: postId, url: `https://x.com/i/web/status/${postId}` });
  }

  return json({ error: "unknown_action" }, 400);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response("origin_not_allowed", { status: 403, headers: { "Vary": "Origin" } });
  }
  const response = await handleRequest(req);
  const headers = new Headers(response.headers);
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
