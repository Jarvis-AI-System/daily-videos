// The AI motion designer: Gemini reads HyperFrames' own design rulebook and writes a custom animated
// sub-composition for every scene. Anything it breaks is sent back once; still broken = the built-in template.
import fs from "node:fs";
import path from "node:path";
import { ask } from "../gemini.js";
import { log } from "../util.js";

const HF_SHA = "6aee7fec1652744b90d522576879c5528ea21eb4"; // pinned HyperFrames rulebook version
const RULES = ["skills/hyperframes/SKILL.md", "skills/hyperframes/references/motion.md", "skills/hyperframes/references/format.md", "skills/hyperframes/references/film.md"];
export const SFX = ["chime", "click-soft", "click", "error", "glitch-1", "glitch-2", "glitch-3", "impact-bass-1", "impact-bass-2", "key-press", "notification", "ping", "pop", "riser", "sparkle", "typing", "whoosh-cinematic", "whoosh-short", "whoosh"];

let rulesText = null;
async function rules(portrait) {
  if (rulesText) return rulesText;
  const files = [...RULES, `skills/hyperframes/references/types/${portrait ? "vertical" : "explainer"}.md`];
  const parts = await Promise.all(files.map(async (f) => {
    const r = await fetch(`https://raw.githubusercontent.com/heygen-com/hyperframes/${HF_SHA}/${f}`, { signal: AbortSignal.timeout(20000) });
    return r.ok ? `===== ${f} =====\n${await r.text()}` : "";
  }));
  rulesText = parts.join("\n\n");
  return rulesText;
}

function brief(s, i, ctx) {
  const media = s.clip ? `FULL-SCREEN STOCK VIDEO plays underneath this scene ("${s.query}"). Keep the scene background TRANSPARENT; add overlays, type and graphics on top. Darken only with semi-transparent gradient shapes if text needs contrast.`
    : s.photo ? `A photo is available: <img src="assets/${s.photo}"> (${s.query}). Use it (full-bleed with slow push-in, framed card, split screen, masked shape…), or ignore it.`
      : `No media. Design the whole frame with type, shapes, icons (inline SVG), diagrams or charts. Background may be transparent (an animated brand background is underneath) or your own.`;
  return `SCENE ${s.id}  (scene ${i + 1} of ${ctx.count}, chapter "${s.heading}")
duration: ${s.dur.toFixed(2)} s (local time 0 → ${s.dur.toFixed(2)})
voice says: "${s.say.replace(/\*/g, "")}"
word timing: ${s.words.map((w) => `${w.t.toFixed(1)}s ${w.w}`).join(" · ")}
design hint from the writer: ${s.type} ${JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => !["say", "type", "heading", "id", "dur", "start", "voice", "audio", "words", "clip", "photo", "query", "design"].includes(k))))}
media: ${media}`;
}

const CONTRACT = (W, H, ctx) => `You are a senior motion designer making a ${ctx.portrait ? "vertical 9:16 YouTube Short" : "16:9 YouTube video"} for the channel "${ctx.channel}" (show: ${ctx.show}).
Canvas ${W}x${H}, 30 fps. Brand: background ${ctx.colors.background.join(" → ")}, accent ${ctx.colors.accent}, second accent ${ctx.colors.accent2}. Fonts available by name: "Anton" (condensed display, headlines/numbers) and "Poppins" (weights 600/700, body). GSAP 3 is loaded globally.

LEVEL: top-tier YouTube editing (think Johnny Harris, Vox, Kurzgesagt, ColdFusion, MKBHD Shorts). Every scene is a designed shot: layered depth, purposeful motion,
kinetic typography synced to the words, numbers that count, diagrams that build, cards with real hierarchy, camera-like moves (push-ins, parallax, rack focus via scale/blur on shapes — not on video).
Something new must happen on screen at least every 1.5 seconds. Animate IN on the matching spoken word (use the word timing). End every scene in a clean held state 0.2 s before its end.
NEVER: plain centered text alone, bullet points without motion design, clip-art, emoji, lorem ipsum, invented facts or numbers not in the voice line.

LAYOUT: everything inside the 90% safe box. The bottom ${ctx.portrait ? "35%" : "22%"} of the frame is RESERVED for captions — put nothing important there.
${ctx.portrait ? "Vertical: big type (headlines 110-160px), stack vertically, use the top 65%." : "Landscape: headlines 90-150px, use the full width, asymmetry welcome."}

OUTPUT FORMAT for each scene — one sub-composition file, exactly this shape:
<template id="ID-template">
  <div data-composition-id="ID" data-width="${W}" data-height="${H}">
    ...markup with short stable ids...
    <style> [data-composition-id="ID"] { position:absolute; inset:0; } [data-composition-id="ID"] .x { ... } </style>
    <script>
      (function(){ const tl = gsap.timeline({ paused: true });
        ...tweens in LOCAL seconds (0 = scene start), scoped selectors like '[data-composition-id="ID"] .x' ...
        window.__timelines = window.__timelines || {}; window.__timelines["ID"] = tl; })();
    </script>
  </div>
</template>
HARD RULES (from the HyperFrames contract): no Date.now, no Math.random (use a tiny seeded function if needed), no fetch, no timers, no repeat:-1 (finite repeats only);
no CSS transform on anything GSAP transforms; animate transforms/opacity/clip-path, not left/top/width/height; no CSS filter on images/video; no <video> or <audio> tags (media is handled outside);
no external URLs; every selector scoped to this composition; valid HTML.

SOUND: you may place up to 3 sound effects per scene, synced to visible actions, from: ${SFX.join(", ")}.`;

export async function designScenes(scenes, ctx, compDir) {
  const portrait = ctx.portrait;
  const [W, H] = portrait ? [1080, 1920] : [1920, 1080];
  const book = await rules(portrait);
  const sfx = [];
  // a few scenes per call keeps answers complete and consistent
  const batches = [];
  for (let i = 0; i < scenes.length; i += portrait ? 4 : 5) batches.push(scenes.slice(i, i + (portrait ? 4 : 5)));
  let made = 0;
  for (const batch of batches) {
    const prompt = `${CONTRACT(W, H, ctx)}\n\nHYPERFRAMES RULEBOOK (follow it; ignore its CLI/Studio/agent-workflow instructions, you only write scene files):\n${book}\n\n` +
      `Design these scenes so they flow as one film (vary layouts, keep one visual language):\n\n${batch.map((s) => brief(s, scenes.indexOf(s), { count: scenes.length })).join("\n\n")}\n\n` +
      `Answer JSON: {"scenes":[{"id":"<scene id>","html":"<template ...>...</template>","sfx":[{"file":"whoosh","at":0.0}]}]}`;
    try {
      const out = await ask(prompt, { json: true, temperature: 0.9 });
      for (const r of out.scenes || []) {
        const s = batch.find((x) => x.id === r.id);
        if (!s || !/<template[\s>]/.test(r.html || "") || !r.html.includes(`data-composition-id="${s.id}"`)) continue;
        fs.writeFileSync(path.join(compDir, `${s.id}.html`), harden(r.html, s.id, s.photo));
        s.design = `compositions/${s.id}.html`;
        made++;
        for (const e of (r.sfx || []).slice(0, 3)) if (SFX.includes(e.file) && e.at >= 0 && e.at < s.dur) sfx.push({ file: e.file, at: +(s.start + e.at).toFixed(2) });
      }
    } catch (e) {
      log("designer batch failed:", e.message.slice(0, 200));
    }
  }
  log(`designer: Gemini designed ${made}/${scenes.length} scenes, ${sfx.length} sound effects`);
  return sfx;
}

// Safety net: strip any media the designer invented (only the scene's own photo may stay), and make sure a scene
// script that throws still registers an (empty) timeline, so one bad scene can't stall the render.
function harden(html, id, photo) {
  html = html
    .replace(/<video[\s\S]*?<\/video>|<video[^>]*\/?>/gi, "")
    .replace(/<audio[\s\S]*?<\/audio>|<audio[^>]*\/?>/gi, "")
    .replace(/<source[^>]*>/gi, "")
    .replace(/<img\b[^>]*>/gi, (tag) => (photo && tag.includes("assets/" + photo) ? tag : ""))
    .replace(/url\((['"]?)(https?:)?\/\/[^)]*\)/gi, "none");
  return html.replace(/<script>([\s\S]*?)<\/script>/g, (m, body) =>
    `<script>try{${body}}catch(e){console.error("scene ${id}",e);}window.__timelines=window.__timelines||{};if(!window.__timelines["${id}"])window.__timelines["${id}"]=gsap.timeline({paused:true});</script>`);
}

// Ask Gemini to fix scenes the HyperFrames checker flagged; scenes still failing fall back to built-in templates.
export async function repairScenes(scenes, problems, ctx, compDir) {
  const bad = scenes.filter((s) => problems[s.id]);
  if (!bad.length) return;
  const [W, H] = ctx.portrait ? [1080, 1920] : [1920, 1080];
  for (const s of bad) {
    try {
      const out = await ask(`${CONTRACT(W, H, ctx)}\n\nThis scene file fails the HyperFrames checker. Fix every problem, keep the design.\n\nPROBLEMS:\n${problems[s.id]}\n\nFILE:\n${fs.readFileSync(path.join(compDir, `${s.id}.html`), "utf8")}\n\nAnswer JSON: {"html":"<template ...>...</template>"}`, { json: true, temperature: 0.3 });
      if (out.html?.includes(`data-composition-id="${s.id}"`)) { fs.writeFileSync(path.join(compDir, `${s.id}.html`), harden(out.html, s.id, s.photo)); continue; }
    } catch (e) { log("repair failed:", s.id, e.message.slice(0, 120)); }
    s.design = null;
    fs.rmSync(path.join(compDir, `${s.id}.html`), { force: true });
  }
}
