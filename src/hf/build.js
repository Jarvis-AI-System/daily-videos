// Turns a script into a HyperFrames project and renders the MP4:
// footage/photos from Pixabay → Gemini designs every scene → HyperFrames checker (+ auto-repair) → 4-worker render.
import fs from "node:fs";
import path from "node:path";
import { ROOT, run, log, duration } from "../util.js";
import { findClip, findPhoto } from "../stock.js";
import { designScenes, repairScenes, reviewScenes, SFX } from "./designer.js";
import { pickLook } from "./looks.js";

const HF = "hyperframes@0.10.10";
const HF_SHA = "6aee7fec1652744b90d522576879c5528ea21eb4";
const GAP = 0.3; // breath between scenes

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

// word start times inside a scene, spread by word length over the spoken part
function wordTimes(say, voice) {
  const ws = say.replace(/\*/g, "").split(/\s+/).filter(Boolean);
  const weights = ws.map((w) => w.replace(/[^\w]/g, "").length + 2);
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = 0.05;
  return ws.map((w, i) => { const r = { w, t }; t += (weights[i] / sum) * voice; return r; });
}

async function sfxFiles(dir) {
  fs.mkdirSync(dir, { recursive: true });
  await Promise.all(SFX.map(async (n) => {
    const f = path.join(dir, `${n}.mp3`);
    if (fs.existsSync(f)) return;
    const r = await fetch(`https://raw.githubusercontent.com/heygen-com/hyperframes/${HF_SHA}/skills/media-use/audio/assets/sfx/${n}.mp3`).catch(() => null);
    if (r?.ok) fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }));
}

// Run the HyperFrames checker and collect its ERRORS per scene file (warnings are ignored).
async function lintProblems(proj) {
  let text = "";
  try { text = await run("npx", ["-y", HF, "lint", "--json"], { cwd: proj }); } catch (err) { text = (err.stdout || "") + "\n" + String(err.message); }
  const problems = {};
  let parsed = null;
  try { parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { /* not JSON */ }
  const add = (id, msg) => { problems[id] = (problems[id] || "") + msg + "\n"; };
  const walk = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const sev = String(o.severity || o.level || o.type || "").toLowerCase();
    const where = JSON.stringify(o).match(/compositions\/(s\d+)\.html/);
    if (where && sev.includes("error") && (o.message || o.code)) add(where[1], String(o.message || o.code).slice(0, 300) + (o.fix ? " Fix: " + o.fix : ""));
    Object.values(o).forEach(walk);
  };
  if (parsed) walk(parsed);
  else for (const line of text.split("\n")) { const m = line.match(/compositions\/(s\d+)\.html/); if (m && /error/i.test(line)) add(m[1], line.trim()); }
  return { problems, text };
}

export async function buildAndRender(script, ch, work, outFile) {
  const portrait = ch.format === "short";
  const [W, H] = portrait ? [1080, 1920] : [1920, 1080];
  const proj = path.join(work, "hf");
  const assets = path.join(proj, "assets");
  const comps = path.join(proj, "compositions");
  for (const d of [assets, comps, path.join(proj, "fonts")]) fs.mkdirSync(d, { recursive: true });

  // timing + ids
  let t = 0;
  script.scenes.forEach((s, i) => {
    s.id = `s${String(i + 1).padStart(2, "0")}`;
    s.dur = +(s.voice + GAP).toFixed(3); s.start = +t.toFixed(3); t += s.dur;
    s.words = wordTimes(s.say, s.voice);
  });
  const total = +t.toFixed(3);

  // media: real footage first, photos second
  const videos = [];
  for (const s of script.scenes) {
    const want = s.media || (s.type === "footage" ? "video" : "photo");
    if (!s.query || want === "none" || s.type === "outro") continue;
    if (want === "video") {
      const clip = await findClip(s.query, assets, { portrait, minSeconds: Math.min(s.dur, 6) });
      if (clip) {
        s.clip = path.basename(clip);
        const loop = (await duration(clip)) < s.dur ? " loop" : "";
        videos.push(`<video class="clip" id="v-${s.id}" src="assets/${s.clip}" muted playsinline${loop} data-start="${s.start}" data-duration="${s.dur}" data-track-index="1" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1"></video>`);
        continue;
      }
    }
    const photo = await findPhoto(s.query, assets, { portrait });
    if (photo) s.photo = path.basename(photo);
  }
  log(`media: ${videos.length} footage clips, ${script.scenes.filter((s) => s.photo).length} photos`);

  // the AI motion designer writes each scene
  // today's look: a different palette, background and mood every day (set "look": "fixed" in the channel file to keep the brand colours)
  const look = ch.look === "fixed" ? null : pickLook(ch.id || ch.name);
  const ctx = { portrait, channel: ch.name, show: ch.show || ch.name, colors: { accent2: "#ff3d81", ...ch.colors, ...(look?.colors || {}) }, look, seed: Math.floor(Date.now() / 864e5) % 97 };
  if (look) log(`look: ${look.name} (${look.bg} background)`);
  let sfx = await designScenes(script.scenes, ctx, comps);

  // voice, sound effects, music
  const narr = await narration(script.scenes, work);
  fs.copyFileSync(narr, path.join(assets, "narration.wav"));
  await sfxFiles(path.join(assets, "sfx"));
  // a whoosh on every cut the designer did not already score
  for (const s of script.scenes.slice(1)) if (!sfx.some((x) => Math.abs(x.at - s.start) < 0.4)) sfx.push({ file: s.clip ? "whoosh-short" : "whoosh", at: Math.max(0, s.start - 0.15) });
  sfx = sfx.filter((x) => fs.existsSync(path.join(assets, "sfx", `${x.file}.mp3`)));
  const sfxTags = sfx.map((x, i) => `<audio class="clip" id="sfx${i}" src="assets/sfx/${x.file}.mp3" data-start="${x.at}" data-volume="${/whoosh/.test(x.file) ? 0.35 : 0.5}" data-track-index="11"></audio>`);
  const musicDir = path.join(ROOT, "assets/music");
  const tracks = fs.existsSync(musicDir) ? fs.readdirSync(musicDir).filter((f) => /\.(mp3|m4a|wav)$/i.test(f)) : [];
  let music = "";
  if (tracks.length) {
    const pick = tracks[Math.floor(Date.now() / 864e5) % tracks.length];
    fs.copyFileSync(path.join(musicDir, pick), path.join(assets, "music" + path.extname(pick)));
    music = `<audio class="clip" id="music" src="assets/music${path.extname(pick)}" loop data-start="0" data-duration="${total}" data-volume="0.08" data-fade-in="1" data-fade-out="2" data-track-index="10"></audio>`;
  }

  for (const f of fs.readdirSync(path.join(ROOT, "assets/fonts"))) fs.copyFileSync(path.join(ROOT, "assets/fonts", f), path.join(proj, "fonts", f));
  fs.copyFileSync(path.join(ROOT, "src/hf/style.css"), path.join(proj, "style.css"));
  fs.copyFileSync(path.join(ROOT, "src/hf/runtime.js"), path.join(proj, "runtime.js"));

  const writeIndex = () => {
    const hosts = script.scenes.filter((s) => s.design).map((s) =>
      `<div id="h-${s.id}" data-composition-id="${s.id}" data-composition-src="${s.design}" data-start="${s.start}" data-duration="${s.dur}" data-track-index="2" data-track-kind="graphics" style="position:absolute;inset:0;z-index:3"></div>`);
    const data = {
      width: W, height: H, duration: total, seed: Math.floor(Date.now() / 864e5) % 97,
      channel: ch.name, show: ch.show || ch.name, captions: ch.captions !== false,
      date: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" }),
      colors: ctx.colors, bg: ctx.look?.bg || "blobs",
      scenes: script.scenes.map(({ audio, words, ...s }) => s),
    };
    const c = ctx.colors, u = Math.min(W, H) / 1080;
    fs.writeFileSync(path.join(proj, "index.html"), `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=${W}, height=${H}" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<link rel="stylesheet" href="style.css" />
<style>:root{--W:${W}px;--H:${H}px;--u:${u}px;--bg1:${c.background[0]};--bg2:${c.background[1]};--accent:${c.accent};--accent2:${c.accent2}}</style>
</head><body class="${portrait ? "portrait" : "landscape"}">
<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}">
<div id="stage"></div>
${videos.join("\n")}
${hosts.join("\n")}
<audio class="clip" id="narration" src="assets/narration.wav" data-start="0" data-duration="${total}" data-track-index="9"></audio>
${music}
${sfxTags.join("\n")}
</div>
<script>window.VIDEO=${JSON.stringify(data).replace(/</g, "\\u003c")};</script>
<script src="runtime.js"></script>
</body></html>
`);
  };
  writeIndex();

  // Creative-director pass: snapshot every designed scene mid-way, Gemini looks at the stills and redesigns weak ones
  const reviewDir = path.join(work, "review");
  try {
    const designed = script.scenes.filter((s) => s.design);
    const at = designed.map((s) => (s.start + s.dur * 0.6).toFixed(2));
    if (at.length) {
      fs.rmSync(reviewDir, { recursive: true, force: true });
      await run("npx", ["-y", HF, "snapshot", ".", "--at", at.join(","), "--no-end", "-o", reviewDir], { cwd: proj });
      const pngs = fs.readdirSync(reviewDir).filter((f) => /^frame-\d+.*\.png$/.test(f)).sort();
      const frames = {};
      for (const [k, f] of pngs.entries()) {
        if (!designed[k]) continue;
        const jpg = path.join(reviewDir, `${designed[k].id}.jpg`);
        await run("ffmpeg", ["-y", "-v", "error", "-i", path.join(reviewDir, f), "-vf", "scale=540:-2", "-q:v", "4", jpg]);
        frames[designed[k].id] = fs.readFileSync(jpg);
      }
      const r = await reviewScenes(script.scenes, frames, ctx, comps);
      script.review = r.scores;
      writeIndex();
    }
  } catch (e) {
    log("review skipped:", e.message.slice(0, 200));
  }

  // HyperFrames checker → Gemini repairs flagged scenes → anything still broken uses the built-in template
  const first = await lintProblems(proj);
  if (Object.keys(first.problems).length) {
    log(`lint: problems in ${Object.keys(first.problems).join(", ")} — asking the designer to fix`);
    await repairScenes(script.scenes, first.problems, ctx, comps);
    writeIndex();
    const second = await lintProblems(proj);
    for (const id of Object.keys(second.problems)) { const s = script.scenes.find((x) => x.id === id); if (s) { s.design = null; fs.rmSync(path.join(comps, `${id}.html`), { force: true }); } }
    writeIndex();
  }
  fs.writeFileSync(path.join(work, "lint.txt"), (await lintProblems(proj)).text);

  log(`hyperframes: rendering ${total.toFixed(1)} s at ${W}x${H} — ${script.scenes.filter((s) => s.design).length} designed scenes, ${videos.length} footage, ${sfx.length} sfx`);
  const t0 = Date.now();
  const render = () => run("npx", ["-y", HF, "render", "--output", path.resolve(outFile), "--fps", "30", "--quality", "standard", "--workers", "4"], { cwd: proj, quiet: false });
  try {
    await render();
  } catch (e) {
    // Safety level 2: drop the AI-designed scenes (keep footage, voice, sound) and render with the built-in templates.
    log(`hyperframes: full render failed (${e.message.slice(0, 300)}) — retrying with built-in scene templates`);
    for (const s of script.scenes) s.design = null;
    writeIndex();
    await render();
    script.fallback = "templates";
  }
  log(`hyperframes: rendered in ${((Date.now() - t0) / 60000).toFixed(1)} min${script.fallback ? " (template fallback)" : ""}`);

  const chapters = [];
  for (const s of script.scenes) if (!chapters.length || chapters.at(-1).heading !== s.heading) chapters.push({ heading: s.heading, at: s.start });
  return { duration: total, chapters };
}
