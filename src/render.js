import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { ROOT, run, log, duration } from "./util.js";
import { findClip } from "./stock.js";

GlobalFonts.registerFromPath(path.join(ROOT, "assets/fonts/Anton-Regular.ttf"), "Anton");
GlobalFonts.registerFromPath(path.join(ROOT, "assets/fonts/Poppins-Bold.ttf"), "PoppinsBold");
GlobalFonts.registerFromPath(path.join(ROOT, "assets/fonts/Poppins-SemiBold.ttf"), "PoppinsSemi");

const FPS = 30;

function wrap(ctx, text, maxW) {
  const lines = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

// Split a scene's narration into short caption pieces (about 7 words) timed by their length.
function captionChunks(text, dur) {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += 7) chunks.push(words.slice(i, i + 7).join(" "));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  let t = 0;
  return chunks.map((c) => { const d = (c.length / total) * dur; const r = { text: c, start: t, end: t + d }; t += d; return r; });
}

function drawCaption(W, H, text, accent) {
  const cv = createCanvas(W, H);
  const ctx = cv.getContext("2d");
  const size = Math.round(W > H ? 58 : 66);
  ctx.font = `${size}px PoppinsBold`;
  const lines = wrap(ctx, text, W * 0.8);
  const lh = size * 1.25;
  const boxH = lines.length * lh + size * 0.6;
  const y0 = H * (W > H ? 0.86 : 0.72) - boxH;
  const boxW = Math.max(...lines.map((l) => ctx.measureText(l).width)) + size;
  ctx.fillStyle = "rgba(0,0,0,0.62)";
  roundRect(ctx, (W - boxW) / 2, y0, boxW, boxH, size * 0.3);
  ctx.fill();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  lines.forEach((l, i) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillText(l, W / 2, y0 + size * 0.3 + i * lh);
  });
  ctx.fillStyle = accent;
  ctx.fillRect((W - boxW) / 2, y0 + boxH - 6, boxW, 6);
  return cv.toBuffer("image/png");
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// A designed "motion graphic" slide used when there is no stock clip: gradient, grid, big on-screen words, chapter tag.
function drawSlide(W, H, scene, ch, index) {
  const cv = createCanvas(W, H);
  const ctx = cv.getContext("2d");
  const [c1, c2] = ch.colors.background;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,0.05)"; ctx.lineWidth = 2;
  for (let x = 0; x < W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y < H; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  // glowing circle, position varies per scene
  const cx = W * (0.2 + ((index * 37) % 60) / 100), cy = H * (0.25 + ((index * 23) % 40) / 100);
  const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, W * 0.4);
  rg.addColorStop(0, ch.colors.accent + "55"); rg.addColorStop(1, "transparent");
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  // chapter tag
  ctx.font = `${Math.round(W * 0.018)}px PoppinsSemi`;
  ctx.textBaseline = "top"; ctx.textAlign = "left";
  const tag = (scene.heading || ch.name).toUpperCase();
  const tw = ctx.measureText(tag).width;
  ctx.fillStyle = ch.colors.accent;
  roundRect(ctx, W * 0.06, H * 0.08, tw + W * 0.03, W * 0.035, 8); ctx.fill();
  ctx.fillStyle = "#0b0b0f"; ctx.fillText(tag, W * 0.075, H * 0.08 + W * 0.008);
  // big words
  const size = Math.round((W > H ? W * 0.075 : W * 0.11));
  ctx.font = `${size}px Anton`;
  ctx.textAlign = "center";
  const lines = wrap(ctx, (scene.show || "").toUpperCase(), W * 0.82).slice(0, 3);
  const top = H * 0.42 - (lines.length * size * 1.1) / 2;
  lines.forEach((l, i) => {
    ctx.fillStyle = i === lines.length - 1 ? ch.colors.accent : "#ffffff";
    ctx.fillText(l, W / 2, top + i * size * 1.1);
  });
  return cv.toBuffer("image/png");
}

// One scene -> one mp4 segment (picture + captions + that scene's voice).
async function renderScene(scene, i, ch, W, H, work) {
  const base = path.join(work, `seg${String(i).padStart(3, "0")}`);
  const dur = scene.dur + 0.25; // small breath between scenes
  const caps = captionChunks(scene.say, scene.dur);
  const capFiles = caps.map((c, k) => { const f = `${base}-cap${k}.png`; fs.writeFileSync(f, drawCaption(W, H, c.text, ch.colors.accent)); return f; });

  let bgArgs, bgFilter;
  const clip = scene.query ? await findClip(scene.query, path.join(work, "clips"), { portrait: H > W, minSeconds: Math.min(dur, 6) }) : null;
  if (clip) {
    const cd = await duration(clip);
    const loop = cd < dur ? ["-stream_loop", "-1"] : [];
    bgArgs = [...loop, "-i", clip];
    bgFilter = `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},setsar=1,eq=brightness=-0.06[bg]`;
  } else {
    const slide = `${base}-slide.png`;
    fs.writeFileSync(slide, drawSlide(Math.round(W * 1.1), Math.round(H * 1.1), scene, ch, i));
    bgArgs = ["-loop", "1", "-framerate", String(FPS), "-i", slide];
    // slow drift across the slightly larger slide = gentle motion
    const dx = Math.round(W * 0.1), dy = Math.round(H * 0.1);
    const dir = i % 2 ? `${dx}*t/${dur.toFixed(2)}` : `${dx}-${dx}*t/${dur.toFixed(2)}`;
    bgFilter = `[0:v]crop=${W}:${H}:'${dir}':'${dy / 2}',fps=${FPS},setsar=1[bg]`;
  }

  const inputs = [...bgArgs, "-i", scene.audio];
  capFiles.forEach((f) => inputs.push("-loop", "1", "-framerate", String(FPS), "-t", dur.toFixed(2), "-i", f));
  let chain = bgFilter, last = "bg";
  caps.forEach((c, k) => {
    const end = k === caps.length - 1 ? dur : c.end;
    chain += `;[${last}][${k + 2}:v]overlay=0:0:enable='between(t,${c.start.toFixed(2)},${end.toFixed(2)})'[o${k}]`;
    last = `o${k}`;
  });
  chain += `;[${last}]format=yuv420p[v];[1:a]apad,atrim=0:${dur.toFixed(2)},aresample=44100[a]`;
  const out = `${base}.mp4`;
  await run("ffmpeg", ["-y", ...inputs, "-filter_complex", chain, "-map", "[v]", "-map", "[a]",
    "-t", dur.toFixed(2), "-r", String(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
    "-c:a", "aac", "-b:a", "160k", "-ac", "2", out]);
  return { file: out, dur, usedClip: !!clip };
}

export async function renderVideo(script, ch, work, outFile) {
  const [W, H] = ch.format === "short" ? [1080, 1920] : [1920, 1080];
  const segs = [];
  for (let i = 0; i < script.scenes.length; i++) {
    segs.push(await renderScene(script.scenes[i], i, ch, W, H, work));
    if (i % 10 === 9) log(`render: ${i + 1}/${script.scenes.length} scenes`);
  }
  log(`render: ${segs.filter((s) => s.usedClip).length}/${segs.length} scenes used stock footage`);
  const list = path.join(work, "concat.txt");
  fs.writeFileSync(list, segs.map((s) => `file '${path.resolve(s.file).replace(/\\/g, "/")}'`).join("\n"));
  const joined = path.join(work, "joined.mp4");
  await run("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);

  // Optional background music: any mp3 in assets/music (e.g. from the YouTube Audio Library).
  const musicDir = path.join(ROOT, "assets/music");
  const tracks = fs.existsSync(musicDir) ? fs.readdirSync(musicDir).filter((f) => /\.(mp3|m4a|wav)$/i.test(f)) : [];
  if (tracks.length) {
    const track = path.join(musicDir, tracks[Math.floor(Math.random() * tracks.length)]);
    await run("ffmpeg", ["-y", "-i", joined, "-stream_loop", "-1", "-i", track, "-filter_complex",
      "[1:a]volume=0.07[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]",
      "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", outFile]);
  } else {
    await run("ffmpeg", ["-y", "-i", joined, "-c", "copy", "-movflags", "+faststart", outFile]);
  }

  // Chapter times for the description (YouTube needs the first at 0:00 and each at least 10 s long).
  const chapters = [];
  let t = 0;
  script.scenes.forEach((s, i) => {
    if (!chapters.length || chapters.at(-1).heading !== s.heading) chapters.push({ heading: s.heading, at: t });
    t += segs[i].dur;
  });
  return { duration: t, chapters };
}

export async function renderThumbnail(script, ch, photoFile, outFile, portrait = false) {
  const [W, H] = portrait ? [720, 1280] : [1280, 720];
  const cv = createCanvas(W, H);
  const ctx = cv.getContext("2d");
  const [c1, c2] = ch.colors.background;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (photoFile) {
    const img = await loadImage(fs.readFileSync(photoFile));
    const s = Math.max(W / img.width, H / img.height);
    ctx.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
    const shade = ctx.createLinearGradient(0, 0, W, 0);
    shade.addColorStop(0, "rgba(0,0,0,0.88)"); shade.addColorStop(0.65, "rgba(0,0,0,0.35)"); shade.addColorStop(1, "rgba(0,0,0,0.1)");
    ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
  }
  ctx.fillStyle = ch.colors.accent;
  ctx.fillRect(0, 0, 18, H);
  // headline: huge, outlined, last line in accent colour
  const head = (script.thumbnail?.headline || script.title).toUpperCase();
  let size = 150;
  let lines;
  do { ctx.font = `${size}px Anton`; lines = wrap(ctx, head, W * 0.62); size -= 6; } while (lines.length * size * 1.05 > H * 0.62 && size > 60);
  ctx.textBaseline = "top"; ctx.textAlign = "left"; ctx.lineJoin = "round";
  const top = H * 0.12;
  lines.forEach((l, i) => {
    ctx.lineWidth = 12; ctx.strokeStyle = "#000"; ctx.strokeText(l, 60, top + i * size * 1.05);
    ctx.fillStyle = i === lines.length - 1 ? ch.colors.accent : "#fff";
    ctx.fillText(l, 60, top + i * size * 1.05);
  });
  if (script.thumbnail?.sub) {
    ctx.font = "46px PoppinsBold";
    const sub = script.thumbnail.sub.toUpperCase();
    const y = top + lines.length * size * 1.05 + 20;
    const w = ctx.measureText(sub).width + 40;
    ctx.fillStyle = ch.colors.accent; roundRect(ctx, 56, y, w, 70, 12); ctx.fill();
    ctx.fillStyle = "#0b0b0f"; ctx.fillText(sub, 76, y + 10);
  }
  ctx.font = "30px PoppinsSemi"; ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fillText(ch.name.toUpperCase(), 60, H - 60);
  fs.writeFileSync(outFile, cv.toBuffer("image/jpeg", 90));
}
