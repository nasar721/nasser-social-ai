import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
const SERVICE_KEY = (() => {
  try {
    const configured = secretMap ? JSON.parse(secretMap)["default"] : undefined;
    return configured ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  } catch {
    return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  }
})();
const X_CLIENT_ID = Deno.env.get("X_CLIENT_ID");
const X_CLIENT_SECRET = Deno.env.get("X_CLIENT_SECRET");
const META_GRAPH_VERSION = Deno.env.get("META_GRAPH_API_VERSION") ?? "v27.0";
const ALLOWED_MASTODON_HOSTS = new Set((Deno.env.get("MASTODON_ALLOWED_INSTANCES") ?? "mastodon.social").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean));
const ALLOWED_APP_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "https://nasser-social-ai-git-feat-reports-and-adkar-rec-616f49-nasar721.vercel.app",
  "https://nasser-social-ai-git-feat-safe-multiplatform-scheduler-nasar721.vercel.app",
]);
const admin = createClient(SUPABASE_URL, SERVICE_KEY ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(req: Request, body: unknown, status = 200) {
  const origin = req.headers.get("Origin") ?? "";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...(ALLOWED_APP_ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

async function requireUser(req: Request) {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data.user ? null : data.user;
}

function validMastodonInstance(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      url.pathname === "/" && !url.search && !url.hash && ALLOWED_MASTODON_HOSTS.has(url.hostname.toLowerCase()) &&
      /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(url.hostname) && !url.hostname.includes("..");
  } catch { return false; }
}

async function providerRequest(input: RequestInfo | URL, init: RequestInit) {
  try {
    return await fetch(input, init);
  } catch (cause) {
    const error = new Error("provider_request_outcome_unknown");
    (error as any).uncertain = true;
    (error as any).cause = cause;
    throw error;
  }
}

async function mastodonFetch(instanceUrl: string, path: string, init: RequestInit = {}) {
  if (!validMastodonInstance(instanceUrl)) throw new Error("mastodon_instance_invalid");
  const base = new URL(instanceUrl);
  const target = new URL(path, base);
  if (target.origin !== base.origin) throw new Error("mastodon_origin_mismatch");
  return await providerRequest(target, { ...init, redirect: "error", signal: AbortSignal.timeout(20000) });
}

async function getXCredential(accountId: string, userId: string) {
  const { data: credential, error } = await admin.from("x_credentials").select("*")
    .eq("social_account_id", accountId).eq("user_id", userId).maybeSingle();
  if (error || !credential) throw new Error("x_credentials_missing");
  if (credential.token_expires_at && new Date(credential.token_expires_at).getTime() < Date.now() + 60000) {
    if (!credential.refresh_token || !X_CLIENT_ID || !X_CLIENT_SECRET) throw new Error("x_token_expired");
    const previousAccessToken = credential.access_token;
    const previousRefreshToken = credential.refresh_token;
    const response = await fetch("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: "Basic " + btoa(X_CLIENT_ID + ":" + X_CLIENT_SECRET),
      },
      redirect: "error",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: previousRefreshToken,
        client_id: X_CLIENT_ID,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      // A parallel scheduler invocation may already have refreshed and saved this account.
      const { data: current } = await admin.from("x_credentials").select("*")
        .eq("social_account_id", accountId).eq("user_id", userId).maybeSingle();
      if (current && (!current.token_expires_at || new Date(current.token_expires_at).getTime() >= Date.now() + 60000)) {
        return current;
      }
      throw new Error("x_token_refresh_failed");
    }
    const refreshed = await response.json();
    if (typeof refreshed.access_token !== "string" || !refreshed.access_token) throw new Error("x_token_refresh_invalid");
    const scopes = typeof refreshed.scope === "string" ? refreshed.scope.split(" ") : credential.scopes;
    const next = {
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token ?? previousRefreshToken,
      token_expires_at: refreshed.expires_in
        ? new Date(Date.now() + Number(refreshed.expires_in) * 1000).toISOString()
        : null,
      scopes,
      updated_at: new Date().toISOString(),
    };
    // Compare-and-swap prevents a late refresh response overwriting a newer credential.
    const { data: saved, error: updateError } = await admin.from("x_credentials").update(next)
      .eq("social_account_id", accountId).eq("user_id", userId)
      .eq("access_token", previousAccessToken).eq("refresh_token", previousRefreshToken)
      .select("*").maybeSingle();
    if (updateError) throw new Error("x_token_refresh_save_failed");
    if (saved) return saved;
    const { data: current } = await admin.from("x_credentials").select("*")
      .eq("social_account_id", accountId).eq("user_id", userId).maybeSingle();
    if (current && (!current.token_expires_at || new Date(current.token_expires_at).getTime() >= Date.now() + 60000)) {
      return current;
    }
    throw new Error("x_token_refresh_conflict");
  }
  return credential;
}

async function publishQueued(row: any) {
  const { data: account, error: accountError } = await admin.from("social_accounts")
    .select("id,provider,external_account_id,connection_status,account_kind")
    .eq("id", row.social_account_id).eq("user_id", row.user_id).maybeSingle();
  if (accountError || !account || account.provider !== row.provider || account.connection_status !== "connected") {
    throw new Error("social_account_not_connected");
  }

  if (row.provider === "x") {
    const credential = await getXCredential(row.social_account_id, row.user_id);
    const scopes = Array.isArray(credential.scopes) ? credential.scopes : [];
    if (!scopes.includes("tweet.write")) throw new Error("x_tweet_write_scope_missing");
    const response = await providerRequest("https://api.x.com/2/tweets", {
      method: "POST",
      headers: { Authorization: `Bearer ${credential.access_token}`, "Content-Type": "application/json" },
      redirect: "error",
      body: JSON.stringify({ text: row.content }),
      signal: AbortSignal.timeout(20000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || typeof payload?.data?.id !== "string") {
      const error = new Error(`x_api_${response.status}`);
      (error as any).httpStatus = response.status;
      throw error;
    }
    const id = String(payload.data.id);
    return { provider_post_id: id, permalink: `https://x.com/i/status/${id}`, http_status: response.status };
  }

  if (row.provider === "mastodon") {
    const { data: credential, error } = await admin.from("mastodon_credentials").select("instance_url,access_token,scopes")
      .eq("social_account_id", row.social_account_id).eq("user_id", row.user_id).maybeSingle();
    if (error || !credential) throw new Error("mastodon_credentials_missing");
    const scopes = Array.isArray(credential.scopes) ? credential.scopes : [];
    if (!scopes.includes("write:statuses")) throw new Error("mastodon_write_scope_missing");
    const response = await mastodonFetch(credential.instance_url, "/api/v1/statuses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credential.access_token}`,
        "Content-Type": "application/json",
      },
      redirect: "error",
      body: JSON.stringify({ status: row.content, visibility: row.visibility }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.id) {
      const error = new Error(`mastodon_api_${response.status}`);
      (error as any).httpStatus = response.status;
      throw error;
    }
    return {
      provider_post_id: String(payload.id),
      permalink: typeof payload.url === "string" ? payload.url : null,
      http_status: response.status,
    };
  }

  if (row.provider === "meta") {
    if (account.account_kind !== "page" || !account.external_account_id) throw new Error("meta_page_required");
    const { data: credential, error } = await admin.from("meta_page_credentials")
      .select("page_access_token,tasks").eq("social_account_id", row.social_account_id)
      .eq("user_id", row.user_id).maybeSingle();
    if (error || !credential?.page_access_token) throw new Error("meta_page_credentials_missing");
    const tasks = Array.isArray(credential.tasks) ? credential.tasks : [];
    if (!tasks.some((task: string) => [
      "CREATE_CONTENT", "PROFILE_PLUS_CREATE_CONTENT", "MANAGE",
      "PROFILE_PLUS_MANAGE", "PROFILE_PLUS_FULL_CONTROL",
    ].includes(task))) throw new Error("meta_create_content_task_missing");

    const endpoint = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(account.external_account_id)}/feed`;
    const response = await providerRequest(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credential.page_access_token}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      redirect: "error",
      body: new URLSearchParams({ message: row.content }),
      signal: AbortSignal.timeout(20000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.error || !payload?.id) {
      const error = new Error(`meta_api_${response.status}`);
      (error as any).httpStatus = response.status;
      throw error;
    }
    let permalink: string | null = null;
    try {
      const lookup = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/${payload.id}`);
      lookup.searchParams.set("fields", "permalink_url");
      const linkResponse = await fetch(lookup, {
        headers: { Authorization: `Bearer ${credential.page_access_token}` },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      const linkPayload = await linkResponse.json().catch(() => ({}));
      if (linkResponse.ok && typeof linkPayload.permalink_url === "string") permalink = linkPayload.permalink_url;
    } catch { /* A confirmed publish does not depend on permalink lookup. */ }
    return { provider_post_id: String(payload.id), permalink, http_status: response.status };
  }

  throw new Error("provider_not_supported");
}

async function runDue() {
  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: stale } = await admin.from("scheduled_social_posts")
    .select("id").eq("status", "processing").lt("updated_at", staleBefore).limit(100);
  for (const item of stale ?? []) {
    await admin.from("scheduled_social_posts").update({
      status: "ambiguous", error_code: "stale_publish_result_unknown", updated_at: new Date().toISOString(),
    }).eq("id", item.id).eq("status", "processing");
  }

  const { data: due, error } = await admin.from("scheduled_social_posts")
    .select("*").eq("status", "queued").lte("scheduled_at", now)
    .order("scheduled_at", { ascending: true }).limit(1);
  if (error) return { error: "queue_unavailable", processed: 0 };

  let published = 0, failed = 0, ambiguous = 0, skipped = 0;
  for (const row of due ?? []) {
    const claimedAt = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin.from("scheduled_social_posts")
      .update({ status: "processing", updated_at: claimedAt })
      .eq("id", row.id).eq("status", "queued").select("id").maybeSingle();
    if (claimError || !claimed) { skipped++; continue; }

    try {
      const result = await publishQueued(row);
      const { error: saveError } = await admin.from("scheduled_social_posts").update({
        ...result, status: "published", published_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", row.id).eq("status", "processing");
      if (saveError) {
        await admin.from("scheduled_social_posts").update({
          status: "ambiguous", error_code: "publish_confirmed_but_save_failed", updated_at: new Date().toISOString(),
        }).eq("id", row.id).eq("status", "processing");
        ambiguous++;
      } else published++;
    } catch (cause) {
      const err = cause as Error & { httpStatus?: number; uncertain?: boolean };
      const uncertain = err.uncertain === true ||
        (typeof err.httpStatus === "number" && ((err.httpStatus >= 200 && err.httpStatus < 300) || err.httpStatus >= 500));
      const status = uncertain ? "ambiguous" : "failed";
      await admin.from("scheduled_social_posts").update({
        status, http_status: err.httpStatus ?? null,
        error_code: String(err.message || "publish_failed").slice(0, 120),
        updated_at: new Date().toISOString(),
      }).eq("id", row.id).eq("status", "processing");
      if (uncertain) ambiguous++; else failed++;
    }
  }
  return { success: true, published, failed, ambiguous, skipped };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return json(req, { ok: true });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return json(req, { error: "server_not_configured" }, 503);
  const origin = req.headers.get("Origin") ?? "";
  if (origin && !ALLOWED_APP_ORIGINS.has(origin)) return json(req, { error: "origin_not_allowed" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(req, { error: "invalid_json" }, 400); }

  if (body.action === "run_due") {
    const secret = req.headers.get("x-cron-secret") ?? "";
    if (!secret) return json(req, { error: "unauthorized" }, 401);
    const { data, error } = await admin.rpc("verify_social_scheduler_cron_secret", { p_secret: secret });
    if (error || data !== true) return json(req, { error: "unauthorized" }, 401);
    return json(req, await runDue());
  }

  const user = await requireUser(req);
  if (!user) return json(req, { error: "unauthorized" }, 401);

  if (body.action === "enqueue") {
    const accountId = typeof body.account_id === "string" ? body.account_id : "";
    const content = typeof body.content === "string" ? body.content.trim() : "";
    const scheduledAt = typeof body.scheduled_at === "string" ? new Date(body.scheduled_at) : null;
    const visibility = body.visibility === "public" ? "public" : "unlisted";
    if (!accountId || !content || content.length > 60000 || !scheduledAt || !Number.isFinite(scheduledAt.getTime())) {
      return json(req, { error: "invalid_schedule" }, 400);
    }
    if (body.confirmed !== true) return json(req, { error: "explicit_confirmation_required" }, 400);
    if (scheduledAt.getTime() < Date.now() + 60000 || scheduledAt.getTime() > Date.now() + 30 * 86400000) {
      return json(req, { error: "schedule_out_of_range", message: "اختر موعدًا بعد دقيقة وحتى 30 يومًا." }, 400);
    }
    const { data: account, error: accountError } = await admin.from("social_accounts")
      .select("id,provider,connection_status,account_kind").eq("id", accountId)
      .eq("user_id", user.id).maybeSingle();
    if (accountError || !account || account.connection_status !== "connected" ||
      !["x", "mastodon", "meta"].includes(account.provider)) {
      return json(req, { error: "connected_account_required" }, 403);
    }
    if (account.provider === "meta" && account.account_kind !== "page") {
      return json(req, { error: "meta_page_required" }, 400);
    }
    if (account.provider === "x" && Array.from(content).length > 280) return json(req, { error: "x_character_limit" }, 400);
    if (account.provider === "mastodon" && Array.from(content).length > 5000) return json(req, { error: "mastodon_character_limit" }, 400);
    const { count: queuedCount, error: countError } = await admin.from("scheduled_social_posts")
      .select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "queued");
    if (countError) return json(req, { error: "schedule_capacity_check_failed" }, 500);
    if ((queuedCount ?? 0) >= 100) return json(req, { error: "schedule_queue_limit_reached" }, 429);
    const { data, error } = await admin.from("scheduled_social_posts").insert({
      user_id: user.id, social_account_id: accountId, provider: account.provider,
      content, visibility: account.provider === "mastodon" ? visibility : "unlisted",
      scheduled_at: scheduledAt.toISOString(), approved_at: new Date().toISOString(),
    }).select("id,provider,scheduled_at,status,content").single();
    if (error || !data) return json(req, { error: "schedule_save_failed" }, 500);
    return json(req, { success: true, post: data });
  }

  if (body.action === "list") {
    const { data, error } = await admin.from("scheduled_social_posts")
      .select("id,social_account_id,provider,content,visibility,scheduled_at,status,permalink,error_code,created_at,published_at")
      .eq("user_id", user.id).order("scheduled_at", { ascending: false }).limit(100);
    if (error) return json(req, { error: "schedule_list_failed" }, 500);
    return json(req, { posts: data ?? [] });
  }

  if (body.action === "cancel") {
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return json(req, { error: "post_id_required" }, 400);
    const { data, error } = await admin.from("scheduled_social_posts").update({
      status: "cancelled", updated_at: new Date().toISOString(),
    }).eq("id", id).eq("user_id", user.id).eq("status", "queued")
      .select("id,status").maybeSingle();
    if (error) return json(req, { error: "cancel_failed" }, 500);
    if (!data) return json(req, { error: "post_not_cancellable" }, 409);
    return json(req, { success: true, post: data });
  }

  return json(req, { error: "unknown_action" }, 400);
});
