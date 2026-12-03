import fs from "node:fs";
import path from "node:path";
import { log } from "./util.js";

// Free stock footage from Pexels (needs a free PEXELS_API_KEY). Without a key the video uses designed slides instead.
const used = new Set();

async function pexels(url) {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return null;
  const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) { log("pexels", res.status); return null; }
  return res.json();
}

async function download(url, file) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

export async function findClip(query, dir, { portrait = false, minSeconds = 3 } = {}) {
  try {
    const data = await pexels(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=${portrait ? "portrait" : "landscape"}&per_page=15`);
    const vids = (data?.videos || []).filter((v) => !used.has(v.id) && v.duration >= minSeconds);
    for (const v of vids) {
      const files = v.video_files.filter((f) => f.file_type === "video/mp4" && f.width && f.height)
        .filter((f) => (portrait ? f.height >= 1280 : f.width >= 1280))
        .sort((a, b) => Math.abs((portrait ? a.height : a.width) - 1920) - Math.abs((portrait ? b.height : b.width) - 1920));
      if (!files.length) continue;
      used.add(v.id);
      fs.mkdirSync(dir, { recursive: true });
      return await download(files[0].link, path.join(dir, `pexels-${v.id}.mp4`));
    }
  } catch (e) {
    log("clip skipped:", query, e.message);
  }
  return null;
}

export async function findPhoto(query, dir) {
  try {
    const data = await pexels(`https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=landscape&per_page=5`);
    const p = data?.photos?.[0];
    if (!p) return null;
    fs.mkdirSync(dir, { recursive: true });
    return await download(p.src.large2x, path.join(dir, `photo-${p.id}.jpg`));
  } catch (e) {
    log("photo skipped:", query, e.message);
    return null;
  }
}
