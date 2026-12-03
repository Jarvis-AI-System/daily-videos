// Turns a script (scenes with type + fields + voice) into a HyperFrames project, then renders the MP4.
import fs from "node:fs";
import path from "node:path";
import { ROOT, run, log, duration } from "../util.js";
import { findClip } from "../stock.js";

const HF = "hyperframes@0.10.10";
const GAP = 0.35; // breath between scenes

async function narration(scenes, dir) {
  const parts = [];
  for (let i = 0; i < scenes.length; i++) {
    const p = path.join(dir, `n${String(i).padStart(3, "0")}.wav`);
    await run("ffmpeg", ["-y", "-v", "error", "-i", scenes[i].audio, "-af", `aresample=44100,apad=whole_dur=${scenes[i].dur.toFixed(3)}`,
      "-t", scenes[i].dur.toFixed(3), "-ac", "2", "-c:a", "pcm_s16le", p]);
    parts.push(p);
  }
  const list = path.join(dir, "narr.txt");
  fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p).replace(/\\/g, "/")}'`).join("\n"));
  const out = path.join(dir, "narration.wav");
  await run("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out]);
  return out;
}

export async function buildAndRender(script, ch, work, outFile) {
  const portrait = ch.format === "short";
  const [W, H] = portrait ? [1080, 1920] : [1920, 1080];
  const proj = path.join(work, "hf");
  fs.mkdirSync(path.join(proj, "clips"), { recursive: true });
  fs.mkdirSync(path.join(proj, "fonts"), { recursive: true });

  // timing
  let t = 0;
  for (const s of script.scenes) { s.dur = +(s.voice + GAP).toFixed(3); s.start = +t.toFixed(3); t += s.dur; }
  const total = +t.toFixed(3);

  // stock footage for "footage" scenes (needs PEXELS_API_KEY; otherwise they become kinetic text)
  const videos = [];
  for (const [i, s] of script.scenes.entries()) {
    if (s.type !== "footage") continue;
    const clip = s.query ? await findClip(s.query, path.join(proj, "clips"), { portrait, minSeconds: Math.min(s.dur, 8) }) : null;
    if (!clip) { s.type = "kinetic"; s.text = s.label || s.say; continue; }
    s.clip = path.basename(clip);
    const loop = (await duration(clip)) < s.dur ? " loop" : "";
    videos.push(`<video class="clip" id="v${i}" src="clips/${s.clip}" muted playsinline${loop} data-start="${s.start}" data-duration="${s.dur}" data-track-index="1"></video>`);
  }

  // voice track
  const narr = await narration(script.scenes, work);
  fs.copyFileSync(narr, path.join(proj, "narration.wav"));
  const musicDir = path.join(ROOT, "assets/music");
  const tracks = fs.existsSync(musicDir) ? fs.readdirSync(musicDir).filter((f) => /\.(mp3|m4a|wav)$/i.test(f)) : [];
  let music = "";
  if (tracks.length) {
    const pick = tracks[Math.floor(Date.now() / 864e5) % tracks.length];
    fs.copyFileSync(path.join(musicDir, pick), path.join(proj, "music" + path.extname(pick)));
    music = `<audio class="clip" src="music${path.extname(pick)}" loop data-start="0" data-duration="${total}" data-volume="0.09" data-fade-in="1" data-fade-out="2" data-track-index="10"></audio>`;
  }

  for (const f of fs.readdirSync(path.join(ROOT, "assets/fonts"))) fs.copyFileSync(path.join(ROOT, "assets/fonts", f), path.join(proj, "fonts", f));
  fs.copyFileSync(path.join(ROOT, "src/hf/style.css"), path.join(proj, "style.css"));
  fs.copyFileSync(path.join(ROOT, "src/hf/runtime.js"), path.join(proj, "runtime.js"));

  const c = ch.colors;
  const data = {
    width: W, height: H, duration: total, seed: Math.floor(Date.now() / 864e5) % 97,
    channel: ch.name, show: ch.show || ch.name, captions: ch.captions !== false,
    date: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" }),
    colors: c,
    scenes: script.scenes.map(({ audio, ...s }) => s),
  };
  const u = Math.min(W, H) / 1080;
  fs.writeFileSync(path.join(proj, "index.html"), `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=${W}, height=${H}" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<link rel="stylesheet" href="style.css" />
<style>:root{--W:${W}px;--H:${H}px;--u:${u}px;--bg1:${c.background[0]};--bg2:${c.background[1]};--accent:${c.accent};--accent2:${c.accent2 || "#ff3d81"}}</style>
</head><body class="${portrait ? "portrait" : "landscape"}">
<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}">
<div id="stage"></div>
<audio class="clip" id="narration" src="narration.wav" data-start="0" data-duration="${total}" data-track-index="9"></audio>
${music}
${videos.join("\n")}
</div>
<script>window.VIDEO=${JSON.stringify(data).replace(/</g, "\\u003c")};</script>
<script src="runtime.js"></script>
</body></html>
`);

  log(`hyperframes: rendering ${total.toFixed(1)} s at ${W}x${H} (${script.scenes.length} scenes, ${videos.length} footage)`);
  const t0 = Date.now();
  await run("npx", ["-y", HF, "render", "--output", path.resolve(outFile), "--fps", "30", "--quality", "standard"], { cwd: proj, quiet: false });
  log(`hyperframes: rendered in ${((Date.now() - t0) / 60000).toFixed(1)} min`);

  const chapters = [];
  for (const s of script.scenes) if (!chapters.length || chapters.at(-1).heading !== s.heading) chapters.push({ heading: s.heading, at: s.start });
  return { duration: total, chapters };
}
