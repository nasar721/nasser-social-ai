import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const FEED_URL = "https://nasar721.blogspot.com/feeds/posts/default?alt=rss";
const ALLOWED_ORIGINS = new Set([
  "https://nasser-social-ai.vercel.app",
  "https://nasser-social-j13383f59-nasar721.vercel.app",
  "https://nasser-social-ai-git-feature-blogger-readonly-a-cf045f-nasar721.vercel.app",
  "https://nasser-social-ai-git-ui-blogger-panel-responsiv-2265d1-nasar721.vercel.app",
  "https://nasser-social-ai-git-fix-blogger-images-compact-abf7ae-nasar721.vercel.app",
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);
const MAX_BYTES = 1024 * 1024;
const MAX_POSTS = 40;

function corsHeadersFor(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-retry-count",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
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
        !(codePoint >= 0xd800 && codePoint <= 0xdfff) ? String.fromCodePoint(codePoint) : "";
    })
    .replace(/&#x([\da-f]+);/gi, (_, n) => {
      const codePoint = parseInt(n, 16);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff &&
        !(codePoint >= 0xd800 && codePoint <= 0xdfff) ? String.fromCodePoint(codePoint) : "";
    })
    .replace(/&amp;/gi, "&");
}

function xmlText(value: string): string {
  const cdata = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  const decoded = decodeEntities(decodeEntities(cdata));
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

function tag(item: string, name: string): string {
  const escaped = name.replace(/[.*+?^{}()|[\]\\]/g, "\\$&");
  const match = item.match(new RegExp(`<(?:[\\w.-]+:)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${escaped}\\s*>`, "i"));
  return match?.[1] ?? "";
}

function attribute(tagText: string, name: string): string {
  const escaped = name.replace(/[.*+?^{}()|[\]\\]/g, "\\$&");
  return tagText.match(new RegExp(`\\b${escaped}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] ?? "";
}

function safeBlogUrl(raw: string): string {
  try {
    const url = new URL(xmlText(raw));
    return url.protocol === "https:" && url.hostname === "nasar721.blogspot.com" ? url.href : "";
  } catch {
    return "";
  }
}

function extractLink(item: string): string {
  const rssLink = safeBlogUrl(tag(item, "link"));
  if (rssLink) return rssLink;
  const linkTags = [...item.matchAll(/<(?:[\\w.-]+:)?link\\b[^>]*\\/?>/gi)].map(match => match[0]);
  const preferred = linkTags.filter(linkTag => {
    const rel = attribute(linkTag, "rel").toLowerCase();
    return !rel || rel === "alternate";
  });
  for (const linkTag of [...preferred, ...linkTags]) {
    const link = safeBlogUrl(attribute(linkTag, "href"));
    if (link) return link;
  }
  return "";
}

function extractImage(raw: string): string | undefined {
  const decoded = decodeEntities(decodeEntities(raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")));
  const candidates = [
    ...decoded.matchAll(/(?:src|data-src)\s*=\s*["']([^"']+)["']/gi),
    ...decoded.matchAll(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*\b(?:url|href)\s*=\s*["']([^"']+)["']/gi),
  ];
  for (const match of candidates) {
    try {
      const url = new URL((match[1] ?? "").split(",")[0].trim());
      const host = url.hostname.toLowerCase();
      const trustedHost = host === "blogger.googleusercontent.com" || host.endsWith(".bp.blogspot.com");
      if (url.protocol === "https:" && trustedHost) return url.href;
    } catch { /* ignore untrusted image URLs */ }
  }
  return undefined;
}

function isTrustedBloggerHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "blogger.com" || host.endsWith(".blogger.com") ||
    host === "blogspot.com" || host.endsWith(".blogspot.com");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const corsHeaders = corsHeadersFor(origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response(JSON.stringify({ error: "origin_not_allowed" }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    // Follow Blogger's canonical redirects, then verify the final host before reading its response.
    const upstream = await fetch(FEED_URL, {
      method: "GET",
      redirect: "follow",
      headers: { "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(15000),
    });
    if (!upstream.ok) throw new Error(`blogger_http_${upstream.status}`);
    const finalUrl = new URL(upstream.url || FEED_URL);
    if (finalUrl.protocol !== "https:" || !isTrustedBloggerHost(finalUrl.hostname)) {
      throw new Error("blogger_redirect_not_allowed");
    }
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!/xml|rss|atom|text\/plain/i.test(contentType)) throw new Error("unexpected_feed_content_type");
    const declaredLength = Number(upstream.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_BYTES) throw new Error("feed_too_large");
    const xml = await upstream.text();
    if (new TextEncoder().encode(xml).byteLength > MAX_BYTES) throw new Error("feed_too_large");
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("unsafe_xml_declaration");
    if (!/<(?:rss|feed|rdf:RDF)\b/i.test(xml)) throw new Error("invalid_blogger_feed");

    const channelTitle = xmlText(tag(xml, "title"));
    const entries = [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].slice(0, MAX_POSTS);
    const posts = entries.map((match, index) => {
      const item = match[2] ?? "";
      const link = extractLink(item);
      const content = tag(item, "content:encoded") || tag(item, "content") ||
        tag(item, "description") || tag(item, "summary");
      const imageSource = tag(item, "content:encoded") || tag(item, "description") ||
        tag(item, "content") || tag(item, "summary");
      return {
        id: link || `blogger-${index}`,
        title: xmlText(tag(item, "title")),
        publishedAt: xmlText(tag(item, "pubDate") || tag(item, "published") || tag(item, "updated")),
        link,
        imageUrl: extractImage(imageSource) ?? extractImage(item),
        summary: xmlText(content),
      };
    }).filter(post => post.title && post.link);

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
    const reason = error instanceof Error ? error.message : "blogger_feed_unavailable";
    return new Response(JSON.stringify({
      connected: false,
      mode: "read_only",
      writeOperationsEnabled: false,
      error: reason,
    }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
    });
  }
});
