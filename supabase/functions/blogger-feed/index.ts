import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const FEED_URL = "https://nasar721.blogspot.com/feeds/posts/default?alt=rss";
const ALLOWED_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "https://nasser-social-j13383f59-nasar721.vercel.app",
  "https://nasser-social-ai-git-feature-blogger-readonly-a-cf045f-nasar721.vercel.app",
  "https://nasser-social-ai-git-ui-blogger-panel-responsiv-2265d1-nasar721.vercel.app",
  "https://nasser-social-ai-git-fix-blogger-images-compact-abf7ae-nasar721.vercel.app",
  // Capacitor Android WebView uses https://localhost; capacitor://localhost
  // and http://localhost are retained for supported native/webview variants.
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);
const MAX_BYTES = 1024 * 1024;

function corsHeadersFor(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-retry-count",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const codePoint = Number(n);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff &&
        !(codePoint >= 0xd800 && codePoint <= 0xdfff)
        ? String.fromCodePoint(codePoint)
        : "";
    })
    .replace(/&#x([\da-f]+);/gi, (_, n) => {
      const codePoint = parseInt(n, 16);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff &&
        !(codePoint >= 0xd800 && codePoint <= 0xdfff)
        ? String.fromCodePoint(codePoint)
        : ""
    })
    .replace(/&amp;/gi, "&");
}

function xmlText(value: string): string {
  let decoded = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Blogger's RSS description contains HTML escaped as XML text; decode before stripping tags.
  decoded = decodeEntities(decodeEntities(decoded));
  return decoded
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|section|article|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractImage(raw: string): string | undefined {
  const decoded = decodeEntities(decodeEntities(raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")));
  const matches = [
    ...decoded.matchAll(/(?:src|data-src)\s*=\s*["']([^"']+)["']/gi),
    ...decoded.matchAll(/<(?:media:content|enclosure)\b[^>]*\b(?:url|href)\s*=\s*["']([^"']+)["']/gi),
  ];
  for (const match of matches) {
    const candidate = (match[1] ?? "").split(",")[0].trim();
    try {
      const url = new URL(candidate);
      const hostAllowed = url.hostname === "blogger.googleusercontent.com" ||
        url.hostname.endsWith(".bp.blogspot.com");
      if (url.protocol === "https:" && hostAllowed) return url.href;
    } catch { /* ignore invalid image URLs */ }
  }
  return undefined;
}

function tag(item: string, name: string): string {
  const match = item.match(new RegExp(`<(?:[\\w.-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${name}\\s*>`, "i"));
  return match?.[1] ?? "";
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const corsHeaders = corsHeadersFor(origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response(JSON.stringify({ error: "origin_not_allowed" }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  try {
    const upstream = await fetch(FEED_URL, {
      method: "GET",
      redirect: "error",
      headers: { "Accept": "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(12000),
    });
    if (!upstream.ok) throw new Error(`blogger_http_${upstream.status}`);
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!/xml|rss|text\/plain/i.test(contentType)) throw new Error("unexpected_feed_content_type");
    const declaredLength = Number(upstream.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_BYTES) throw new Error("feed_too_large");
    const xml = await upstream.text();
    if (new TextEncoder().encode(xml).byteLength > MAX_BYTES) throw new Error("feed_too_large");
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("unsafe_xml_declaration");

    const channelTitle = xmlText(tag(xml, "title"));
    const items = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0, 30);
    const posts = items.map(([_, item], index) => {
      const rawLink = xmlText(tag(item, "link"));
      let link = "";
      try {
        const parsed = new URL(rawLink);
        if (parsed.protocol === "https:" && parsed.hostname === "nasar721.blogspot.com") link = parsed.href;
      } catch { /* ignore malformed links */ }
      return {
        id: link || `blogger-${index}`,
        title: xmlText(tag(item, "title")),
        publishedAt: xmlText(tag(item, "pubDate")),
        link,
        imageUrl: extractImage(tag(item, "description")) ?? extractImage(tag(item, "content:encoded")),
        // Preserve the full readable text while extracting the first trusted Blogger image separately.
        summary: xmlText(tag(item, "description")),
      };
    }).filter((post) => post.title && post.link);

    return new Response(JSON.stringify({
      connected: true,
      mode: "read_only",
      writeOperationsEnabled: false,
      source: "https://nasar721.blogspot.com/",
      feedTitle: channelTitle,
      fetchedAt: new Date().toISOString(),
      count: posts.length,
      posts,
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch (error) {
    return new Response(JSON.stringify({
      connected: false,
      mode: "read_only",
      writeOperationsEnabled: false,
      error: error instanceof Error ? error.message : "blogger_feed_unavailable",
    }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
    });
  }
});
