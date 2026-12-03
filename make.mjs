// Makes one video for one channel, start to finish, and uploads it.
//   node make.mjs --channel ai-news            (make + upload)
//   node make.mjs --channel ai-news --no-upload --minutes 2   (test on the laptop)
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadEnv, log, readJson, writeJson } from "./src/util.js";
import { research, writeScript } from "./src/script.js";
import { voiceAll } from "./src/voice.js";
import { renderVideo, renderThumbnail } from "./src/render.js";
import { findPhoto } from "./src/stock.js";
import { upload } from "./src/youtube.js";
import { notify } from "./src/notify.js";

loadEnv();
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? def : process.argv[i + 1]; };
const flag = (name) => process.argv.includes(`--${name}`);

const id = arg("channel");
if (!id) { console.error("Usage: node make.mjs --channel <id> [--no-upload] [--minutes N]"); process.exit(1); }
const ch = readJson(path.join(ROOT, "channels", `${id}.json`));
if (!ch) { console.error(`No channels/${id}.json`); process.exit(1); }
if (process.env.CHANNEL_NAME) ch.name = process.env.CHANNEL_NAME; // real name kept out of the public code

const minutes = Number(arg("minutes", ch.minutes));
const stamp = new Date().toISOString().slice(0, 10);
const work = path.join(ROOT, "out", `${id}-${stamp}`);
fs.mkdirSync(work, { recursive: true });
const historyFile = path.join(ROOT, "state", `${id}.json`);
const history = readJson(historyFile, []);

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// Next occurrence of the channel's publish time (India time), as an ISO string for YouTube.
function nextPublish(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const now = new Date();
  const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, m) - 330 * 60e3);
  while (t - now < 30 * 60e3) t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString();
}

try {
  log(`== ${ch.name}: ${minutes} min ${ch.format} video ==`);
  const res = await research(ch, history);
  log(`topic: ${res.theme}`);
  const script = await writeScript(ch, res, minutes);
  writeJson(path.join(work, "script.json"), script);

  await voiceAll(script.scenes, ch, path.join(work, "voice"));
  const video = path.join(work, "video.mp4");
  const { duration, chapters } = await renderVideo(script, ch, work, video);
  log(`video: ${mmss(duration)} -> ${video}`);

  const photo = await findPhoto(script.thumbnail?.query || script.title, path.join(work, "clips"));
  const thumb = path.join(work, "thumbnail.jpg");
  await renderThumbnail(script, ch, photo, thumb, ch.format === "short");

  // Description: Gemini's text + chapters + sources + AI disclosure + hashtags.
  const ok = chapters.length >= 3 && chapters.every((c, i) => (chapters[i + 1]?.at ?? duration) - c.at >= 10);
  const desc = [
    script.description,
    ok && ch.format !== "short" ? "Chapters:\n" + chapters.map((c) => `${mmss(c.at)} ${c.heading}`).join("\n") : "",
    res.sources.length ? "Sources:\n" + res.sources.map((s) => `- ${s.title}: ${s.link}`).join("\n") : "",
    ch.footer || "",
    (script.hashtags || []).slice(0, 3).join(" ") + (ch.format === "short" ? " #Shorts" : ""),
  ].filter(Boolean).join("\n\n");
  fs.writeFileSync(path.join(work, "description.txt"), `${script.title}\n\n${desc}\n\nTAGS: ${script.tags.join(", ")}`);

  let videoId = null;
  if (flag("no-upload")) {
    log("upload skipped (--no-upload). Files are in", work);
  } else {
    const refreshToken = process.env.YT_REFRESH_TOKEN || process.env[`YT_REFRESH_TOKEN_${id.toUpperCase().replace(/-/g, "_")}`];
    if (!refreshToken) throw new Error(`No YouTube token for ${id}. Run: node auth.mjs --channel ${id}`);
    const publishAt = nextPublish(ch.publishTimeIST);
    const v = await upload({
      file: video, thumb, title: script.title, description: desc, tags: script.tags,
      categoryId: ch.categoryId, language: ch.languageCode, publishAt, privacy: ch.privacy || "public", refreshToken,
    });
    videoId = v.id;
    await notify(`✅ ${ch.name}: "${script.title}" (${mmss(duration)})\nhttps://youtu.be/${v.id}${publishAt ? `\nGoes public: ${publishAt}` : ""}`);
  }

  if (!videoId) { log("done (test run, history not saved)"); process.exit(0); }
  history.push({ date: stamp, title: script.title, theme: res.theme, links: res.sources.map((s) => s.link), videoId });
  writeJson(historyFile, history.slice(-200));
  log("done");
} catch (e) {
  log("FAILED:", e.message);
  await notify(`❌ ${ch.name} failed: ${e.message.slice(0, 500)}`);
  process.exit(1);
}
