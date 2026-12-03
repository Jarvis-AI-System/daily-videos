// Makes one video for one show, start to finish, and uploads it to the channel.
//   node make.mjs --channel ai-news                         (make + upload)
//   node make.mjs --channel ai-news --no-upload --minutes 2 (test only)
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadEnv, log, readJson, writeJson } from "./src/util.js";
import { research, writeScript } from "./src/script.js";
import { voiceAll } from "./src/voice.js";
import { renderThumbnail, renderVideo } from "./src/render.js";
import { buildAndRender } from "./src/hf/build.js";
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

// Next occurrence of a wall-clock time in a time zone (default US Eastern, where most foreign viewers are),
// daylight saving handled by the zone itself. Returns an ISO string for YouTube's publishAt.
function nextPublish(hhmm, zone = "America/New_York") {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const offsetMin = (d) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(d).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 60000;
  };
  const now = new Date();
  for (let add = 0; add < 3; add++) {
    const day = new Date(now.getTime() + add * 864e5);
    const local = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(day).split("-").map(Number);
    let t = Date.UTC(local[0], local[1] - 1, local[2], h, m);
    t -= offsetMin(new Date(t)) * 60000;
    if (t - now.getTime() > 30 * 60e3) return new Date(t).toISOString();
  }
  return null;
}

try {
  log(`== ${ch.name}: ${minutes} min ${ch.format} video ==`);
  const res = await research(ch, history);
  log(`topic: ${res.theme}`);
  const script = await writeScript(ch, res, minutes);
  writeJson(path.join(work, "script.json"), script);

  await voiceAll(script.scenes, ch, path.join(work, "voice"));
  const video = path.join(work, "video.mp4");
  let duration, chapters;
  try {
    ({ duration, chapters } = await buildAndRender(script, ch, work, video));
  } catch (e) {
    // Safety level 3: HyperFrames itself failed twice — make the video with the simple FFmpeg renderer so the day is never lost.
    log(`HyperFrames failed twice (${e.message.slice(0, 300)}) — using the simple renderer`);
    await notify(`⚠️ ${ch.name}: HyperFrames failed, used the simple renderer. ${e.message.slice(0, 200)}`);
    ({ duration, chapters } = await renderVideo(script, ch, work, video));
  }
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
    const refreshToken = process.env.YT_REFRESH_TOKEN; // one channel for every show
    if (!refreshToken) throw new Error("No YouTube token yet (YT_REFRESH_TOKEN). Run: node auth.mjs");
    // Hand-started test uploads stay private (no publish time); daily runs are scheduled for US prime time.
    const publishAt = process.env.UPLOAD_PRIVATE ? undefined : nextPublish(ch.publishTime, ch.publishZone);
    const v = await upload({
      file: video, thumb, title: script.title, description: desc, tags: script.tags,
      categoryId: ch.categoryId, language: ch.languageCode, publishAt, privacy: process.env.UPLOAD_PRIVATE ? "private" : (ch.privacy || "public"), refreshToken,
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
