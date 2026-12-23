import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
const SERVICE_KEY = secretMap ? JSON.parse(secretMap)["default"] : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const GRAPH_VERSION = Deno.env.get("META_GRAPH_API_VERSION") ?? "v27.0";
const ALLOWED_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "https://nasser-social-ai-git-feat-meta-page-connection-nasar721.vercel.app",
  "https://nasser-social-khj04v5um-nasar721.vercel.app",
  "https://nasser-social-ai-git-feat-ai-analytics-repair-nasar721.vercel.app",
]);

const admin = createClient(SUPABASE_URL, SERVICE_KEY ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(req: Request, body: unknown, status = 200) {
  const origin = req.headers.get("Origin") ?? "";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "null",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Content-Type": "application/json; charset=utf-8",
      "Vary": "Origin",
    },
  });
}

async function requireUser(req: Request) {
  const header = req.headers.get("Authorization") ?? "";
  const jwt = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!jwt) return null;
  const { data, error } = await admin.auth.getUser(jwt);
  return error || !data.user ? null : data.user;
}

function canPublish(tasks: string[] = []) {
  return tasks.some((task) => [
    "CREATE_CONTENT", "PROFILE_PLUS_CREATE_CONTENT", "MANAGE",
    "PROFILE_PLUS_MANAGE", "PROFILE_PLUS_FULL_CONTROL",
  ].includes(task));
}

async function getOwnedPages(userId: string, accountIds: string[]) {
  if (!Array.isArray(accountIds) || accountIds.length < 1 || accountIds.length > 2 ||
      accountIds.some((id) => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))) {
    throw new Error("invalid_target_pages");
  }
  const { data, error } = await admin.from("social_accounts")
    .select("id,display_name,external_account_id,connection_status,provider,account_kind")
    .eq("user_id", userId).eq("provider", "meta").eq("account_kind", "page")
    .eq("connection_status", "connected").in("id", accountIds);
  if (error || !data || data.length !== accountIds.length) throw new Error("page_not_connected");
  const { data: creds, error: credError } = await admin.from("meta_page_credentials")
    .select("social_account_id,page_access_token,tasks")
    .eq("user_id", userId).in("social_account_id", accountIds);
  if (credError || !creds || creds.length !== accountIds.length) throw new Error("page_credentials_missing");
  const byId = new Map(creds.map((c) => [c.social_account_id, c]));
  return data.map((page) => {
    const credential = byId.get(page.id);
    if (!credential?.page_access_token || !canPublish(credential.tasks ?? [])) {
      throw new Error("page_publish_permission_missing");
    }
    return { ...page, credential };
  });
}

async function preview(req: Request, userId: string, accountIds: string[]) {
  const pages = await getOwnedPages(userId, accountIds);
  const { data, error } = await admin.rpc("facebook_adkar_pick", { p_account_ids: pages.map((p) => p.id) }).maybeSingle();
  if (error) throw new Error("preview_source_unavailable");
  if (!data?.content || !data?.content_hash) throw new Error("no_new_adkar_available");

  const { data: saved, error: saveError } = await admin.from("facebook_adkar_previews").insert({
    user_id: userId,
    target_account_ids: pages.map((p) => p.id),
    category: data.category,
    content: data.content,
    content_hash: data.content_hash,
  }).select("id,expires_at").single();
  if (saveError || !saved) throw new Error("preview_save_failed");

  return json(req, {
    preview_id: saved.id,
    expires_at: saved.expires_at,
    content: data.content,
    category: data.category,
    targets: pages.map((p) => ({ id: p.id, name: p.display_name })),
    publishing_enabled: false,
    requires_confirmation: true,
  });
}

async function publish(req: Request, userId: string, previewId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(previewId)) throw new Error("invalid_preview_id");
  const { data: previewRow, error } = await admin.from("facebook_adkar_previews")
    .select("id,user_id,target_account_ids,category,content,content_hash,expires_at,used_at")
    .eq("id", previewId).eq("user_id", userId).maybeSingle();
  if (error || !previewRow) throw new Error("preview_not_found");
  if (previewRow.used_at) throw new Error("preview_already_used");
  if (new Date(previewRow.expires_at).getTime() < Date.now()) throw new Error("preview_expired");

  // Consume the one-time approval before making any external request.
  const { data: consumed, error: consumeError } = await admin.from("facebook_adkar_previews")
    .update({ used_at: new Date().toISOString() })
    .eq("id", previewId).eq("user_id", userId).is("used_at", null)
    .select("id").maybeSingle();
  if (consumeError || !consumed) throw new Error("preview_already_used");

  const pages = await getOwnedPages(userId, previewRow.target_account_ids);
  const results = [];
  for (const page of pages) {
    const { data: reservation, error: reserveError } = await admin.from("facebook_adkar_publish_log")
      .insert({
        social_account_id: page.id,
        user_id: userId,
        content_hash: previewRow.content_hash,
        category: previewRow.category,
        content: previewRow.content,
        status: "pending",
      }).select("id").single();

    if (reserveError || !reservation) {
      results.push({ page: page.display_name, status: "skipped_duplicate_or_reserved" });
      continue;
    }

    try {
      const form = new URLSearchParams({
        message: previewRow.content,
        access_token: page.credential.page_access_token,
      });
      const response = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${page.external_account_id}/feed`,
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form },
      );
      const payload = await response.json();
      if (!response.ok || payload.error || typeof payload.id !== "string") {
        await admin.from("facebook_adkar_publish_log").update({
          status: "failed",
          error_code: String(payload.error?.code ?? "meta_publish_failed").slice(0, 80),
        }).eq("id", reservation.id).eq("user_id", userId).eq("social_account_id", page.id);
        results.push({ page: page.display_name, status: "failed", error: "meta_publish_failed" });
        continue;
      }
      await admin.from("facebook_adkar_publish_log").update({
        status: "published",
        provider_post_id: payload.id,
        published_at: new Date().toISOString(),
      }).eq("id", reservation.id).eq("user_id", userId).eq("social_account_id", page.id);
      results.push({ page: page.display_name, status: "published" });
    } catch {
      await admin.from("facebook_adkar_publish_log").update({
        status: "failed", error_code: "network_or_response_error",
      }).eq("id", reservation.id).eq("user_id", userId).eq("social_account_id", page.id);
      results.push({ page: page.display_name, status: "failed", error: "network_or_response_error" });
    }
  }
  return json(req, { results, note: "Page tokens were used only on the server and were not returned." });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return json(req, { ok: true });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return json(req, { error: "server_not_configured" }, 503);
  const origin = req.headers.get("Origin") ?? "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(req, { error: "origin_not_allowed" }, 403);
  const user = await requireUser(req);
  if (!user) return json(req, { error: "unauthorized" }, 401);

  let body: { action?: string; page_ids?: string[]; preview_id?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_json" }, 400); }

  try {
    if (body.action === "preview") {
      return await preview(req, user.id, body.page_ids ?? []);
    }
    if (body.action === "publish") {
      if (typeof body.preview_id !== "string") return json(req, { error: "preview_id_required" }, 400);
      return await publish(req, user.id, body.preview_id);
    }
    return json(req, { error: "unknown_action" }, 400);
  } catch (error) {
    const code = error instanceof Error ? error.message : "internal_error";
    const safe = new Set([
      "invalid_target_pages", "page_not_connected", "page_credentials_missing",
      "page_publish_permission_missing", "preview_source_unavailable",
      "no_new_adkar_available", "preview_save_failed", "invalid_preview_id",
      "preview_not_found", "preview_already_used", "preview_expired",
    ]);
    return json(req, { error: safe.has(code) ? code : "request_failed" }, 400);
  }
});
