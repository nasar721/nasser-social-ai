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
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);

const admin = createClient(SUPABASE_URL, SERVICE_KEY ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

function response(req: Request, body: unknown, status = 200) {
  const origin = req.headers.get("Origin") ?? "";
  const corsOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "null";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": corsOrigin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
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

type MetaPage = {
  id: string;
  name: string;
  category?: string;
  tasks?: string[];
  access_token: string;
};

async function fetchManagedPages(userToken: string): Promise<MetaPage[]> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/accounts`);
  url.searchParams.set("fields", "id,name,category,tasks,access_token");
  url.searchParams.set("limit", "100");
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  const payload = await res.json();
  if (!res.ok || payload.error) {
    const code = payload.error?.code;
    throw new Error(code === 190 ? "facebook_session_expired" : "facebook_pages_unavailable");
  }
  return Array.isArray(payload.data) ? payload.data : [];
}

function canCreateContent(tasks: string[] = []) {
  return tasks.some(task => [
    "CREATE_CONTENT",
    "PROFILE_PLUS_CREATE_CONTENT",
    "MANAGE",
    "PROFILE_PLUS_MANAGE",
    "PROFILE_PLUS_FULL_CONTROL",
  ].includes(task));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, { ok: true });
  if (req.method !== "POST") return response(req, { error: "method_not_allowed" }, 405);
  if (!SERVICE_KEY || !SUPABASE_URL) return response(req, { error: "server_not_configured" }, 503);
  const origin = req.headers.get("Origin") ?? "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return response(req, { error: "origin_not_allowed" }, 403);

  const user = await requireUser(req);
  if (!user) return response(req, { error: "unauthorized" }, 401);

  let body: { action?: string; user_access_token?: string; page_id?: string };
  try { body = await req.json(); } catch { return response(req, { error: "invalid_json" }, 400); }
  const userToken = typeof body.user_access_token === "string" ? body.user_access_token : "";
  if (userToken.length < 30 || userToken.length > 4096) {
    return response(req, { error: "facebook_token_missing", message: "لم يصل رمز Facebook من جلسة المصادقة. أعد ربط Facebook." }, 400);
  }

  try {
    const pages = await fetchManagedPages(userToken);
    if (body.action === "list_pages") {
      return response(req, {
        pages: pages.filter(page => page.id && page.name).map(page => ({
          id: page.id,
          name: page.name,
          category: page.category ?? null,
          tasks: page.tasks ?? [],
          can_create_content: canCreateContent(page.tasks ?? []),
        })),
      });
    }

    if (body.action === "select_page") {
      const pageId = typeof body.page_id === "string" ? body.page_id : "";
      if (!pageId) return response(req, { error: "page_id_required" }, 400);
      const page = pages.find(item => item.id === pageId);
      if (!page || !page.access_token) return response(req, { error: "page_not_available" }, 404);
      if (!canCreateContent(page.tasks ?? [])) {
        return response(req, { error: "create_content_permission_required", message: "هذه الصفحة لا تمنح مهمة إنشاء المحتوى. حدّث صلاحيات الصفحة ثم أعد المحاولة." }, 403);
      }

      const { data: existing, error: lookupError } = await admin.from("social_accounts")
        .select("id")
        .eq("user_id", user.id)
        .eq("provider", "meta")
        .eq("external_account_id", page.id)
        .maybeSingle();
      if (lookupError) throw new Error("database_lookup_failed");

      let accountId = existing?.id as string | undefined;
      const accountFields = {
        user_id: user.id,
        provider: "meta",
        external_account_id: page.id,
        display_name: page.name,
        account_kind: "page",
        connection_status: "connected",
        connected_at: new Date().toISOString(),
      };
      if (accountId) {
        const { error } = await admin.from("social_accounts").update(accountFields)
          .eq("id", accountId).eq("user_id", user.id);
        if (error) throw new Error("database_account_save_failed");
      } else {
        const { data, error } = await admin.from("social_accounts").insert(accountFields)
          .select("id").single();
        if (error || !data) throw new Error("database_account_save_failed");
        accountId = data.id;
      }

      const { error: credentialError } = await admin.from("meta_page_credentials").upsert({
        social_account_id: accountId,
        user_id: user.id,
        page_access_token: page.access_token,
        tasks: page.tasks ?? [],
        updated_at: new Date().toISOString(),
      });
      if (credentialError) throw new Error("database_credential_save_failed");

      return response(req, {
        success: true,
        page: { id: page.id, name: page.name, category: page.category ?? null },
        publishing_enabled: false,
      });
    }

    return response(req, { error: "unknown_action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "internal_error";
    const safeMessage = message === "facebook_session_expired"
      ? "انتهت صلاحية تفويض Facebook. أعد ربط الهوية ثم حاول مجددًا."
      : message === "facebook_pages_unavailable"
        ? "تعذر جلب صفحات Facebook. تحقق من صلاحيات الصفحات في إعدادات Meta."
        : "تعذر إكمال ربط الصفحة. لم يتم تفعيل النشر.";
    console.error("meta-pages request failed", message);
    return response(req, { error: message, message: safeMessage }, 502);
  }
});
