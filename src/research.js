import { log } from "./util.js";

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";

const decode = (s = "") =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&#8217;|&rsquo;/g, "'").replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#\d+;/g, " ").replace(/\s+/g, " ").trim();

const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
};

// Read RSS / Atom feeds and return recent items, newest first.
export async function readFeeds(feeds, { hours = 48, max = 60 } = {}) {
  const since = Date.now() - hours * 3600e3;
  const items = [];
  await Promise.all(feeds.map(async (url) => {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(String(res.status));
      const xml = await res.text();
      const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
      const source = new URL(url).hostname.replace(/^www\./, "");
      for (const b of blocks) {
        const link = decode(tag(b, "link")) || (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || "";
        const date = new Date(decode(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date")));
        const it = {
          title: decode(tag(b, "title")),
          summary: decode(tag(b, "description") || tag(b, "summary") || tag(b, "content")).slice(0, 500),
          link, source, date: isNaN(date) ? null : date.toISOString(),
        };
        if (it.title && it.link && (!it.date || Date.parse(it.date) >= since)) items.push(it);
      }
    } catch (e) {
      log(`feed skipped (${e.message}):`, url);
    }
  }));
  const seen = new Set();
  return items
    .filter((i) => { const k = i.title.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
    .slice(0, max);
}

// Fetch an article and return its readable text (rough, no dependencies).
export async function readArticle(url, maxChars = 4000) {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) return "";
    let html = await res.text();
    html = html.replace(/<(script|style|nav|header|footer|aside|form|noscript)[\s\S]*?<\/\1>/gi, " ");
    const paras = (html.match(/<p[\s>][\s\S]*?<\/p>/gi) || []).map(decode).filter((p) => p.length > 60);
    return paras.join("\n").slice(0, maxChars);
  } catch {
    return "";
  }
}
