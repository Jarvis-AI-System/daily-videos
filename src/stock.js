import fs from "node:fs";
import path from "node:path";
import { log } from "./util.js";

// Free stock footage and photos: Pixabay (PIXABAY_API_KEY) first, Pexels (PEXELS_API_KEY) if that is set too.
const used = new Set();

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) { log("stock search", res.status, url.replace(/key=[^&]+/, "key=…")); return null; }
  return res.json();
}

async function download(url, file) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

async function pixabayClip(query, dir, portrait, minSeconds) {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return null;
  const data = await getJson(`https://pixabay.com/api/videos/?key=${key}&q=${encodeURIComponent(query)}&safesearch=true&per_page=30`);
  const hits = (data?.hits || []).filter((h) => !used.has("pb" + h.id) && h.duration >= minSeconds);
  // prefer clips whose shape matches the video (portrait for Shorts)
  hits.sort((a, b) => {
    const fit = (h) => { const v = h.videos.large?.width ? h.videos.large : h.videos.medium; return portrait ? (v.height > v.width ? 0 : 1) : (v.width >= v.height ? 0 : 1); };
    return fit(a) - fit(b);
  });
  for (const h of hits) {
    // closest to 1080p: 4K files are slow to render, 720p looks soft
    const v = [h.videos.large, h.videos.medium].filter((x) => x?.url && Math.max(x.width, x.height) >= 1280)
      .sort((p, q) => Math.abs(Math.max(p.width, p.height) - 1920) - Math.abs(Math.max(q.width, q.height) - 1920))[0];
    if (!v) continue;
    used.add("pb" + h.id);
    return download(v.url, path.join(dir, `pixabay-${h.id}.mp4`));
  }
  return null;
}

async function pexelsClip(query, dir, portrait, minSeconds) {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return null;
  const data = await getJson(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=${portrait ? "portrait" : "landscape"}&per_page=15`, { Authorization: key });
  for (const v of (data?.videos || []).filter((v) => !used.has("px" + v.id) && v.duration >= minSeconds)) {
    const files = v.video_files.filter((f) => f.file_type === "video/mp4" && (portrait ? f.height >= 1280 : f.width >= 1280))
      .sort((a, b) => Math.abs((portrait ? a.height : a.width) - 1920) - Math.abs((portrait ? b.height : b.width) - 1920));
    if (!files.length) continue;
    used.add("px" + v.id);
    return download(files[0].link, path.join(dir, `pexels-${v.id}.mp4`));
  }
  return null;
}

export async function findClip(query, dir, { portrait = false, minSeconds = 3 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  for (const fn of [pixabayClip, pexelsClip]) {
    try { const f = await fn(query, dir, portrait, minSeconds); if (f) return f; } catch (e) { log("clip skipped:", query, e.message); }
  }
  return null;
}

export async function findPhoto(query, dir, { portrait = false } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  try {
    const key = process.env.PIXABAY_API_KEY;
    if (key) {
      const data = await getJson(`https://pixabay.com/api/?key=${key}&q=${encodeURIComponent(query)}&image_type=photo&orientation=${portrait ? "vertical" : "horizontal"}&safesearch=true&per_page=20`);
      const h = (data?.hits || []).find((x) => !used.has("pp" + x.id));
      if (h) { used.add("pp" + h.id); return download(h.largeImageURL, path.join(dir, `photo-${h.id}.jpg`)); }
    }
    const pk = process.env.PEXELS_API_KEY;
    if (pk) {
      const data = await getJson(`https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=${portrait ? "portrait" : "landscape"}&per_page=5`, { Authorization: pk });
      const p = data?.photos?.[0];
      if (p) return download(p.src.large2x, path.join(dir, `photo-${p.id}.jpg`));
    }
  } catch (e) {
    log("photo skipped:", query, e.message);
  }
  return null;
}
