// The AI motion designer: Gemini reads HyperFrames' own design rulebook and writes a custom animated
// sub-composition for every scene. Anything it breaks is sent back once; still broken = the built-in template.
import fs from "node:fs";
import path from "node:path";
import { ask } from "../gemini.js";
import { log } from "../util.js";
import { assignRecipes } from "./looks.js";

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
design hint from the writer: ${s.type} ${JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => !["say", "type", "heading", "id", "dur", "start", "voice", "audio", "words", "clip", "photo", "query", "design", "recipe"].includes(k))))}
media: ${media}
MOTION RECIPE (required hero of this scene — build it for real, with the scene's own words/numbers; do NOT fall back to plain text): ${s.recipe || "any strong motion graphic"}
${s.clip ? "" : `OWN BACKGROUND (required): paint this scene's own animated background layer (moving gradient, rotating shapes, scanning lines, light sweep, drifting grid — whatever fits the look) so the frame is never a flat or static backdrop. ${s.photo ? "" : "Do not rely on the shared background."}`}`;
}

const CONTRACT = (W, H, ctx) => `You are a senior motion designer making a ${ctx.portrait ? "vertical 9:16 YouTube Short" : "16:9 YouTube video"} for the channel "${ctx.channel}" (show: ${ctx.show}).
Canvas ${W}x${H}, 30 fps. Brand: background ${ctx.colors.background.join(" → ")}, accent ${ctx.colors.accent}, second accent ${ctx.colors.accent2}. Fonts available by name: "Anton" (condensed display, headlines/numbers) and "Poppins" (weights 600/700, body). GSAP 3 is loaded globally.
${ctx.look ? `TODAY'S LOOK "${ctx.look.name}" (this video only — it is deliberately different from other days): ${ctx.look.feel}. Use these colours and this mood in every scene; the colours above are already today's.` : ""}

LEVEL: top-tier YouTube editing (think Johnny Harris, Vox, Kurzgesagt, ColdFusion, MKBHD Shorts). Every scene is a designed shot: layered depth, purposeful motion,
kinetic typography synced to the words, numbers that count, diagrams that build, cards with real hierarchy, camera-like moves (push-ins, parallax, rack focus via scale/blur on shapes — not on video).
Something new must happen on screen at least every 1.5 seconds. Animate IN on the matching spoken word (use the word timing). End every scene in a clean held state 0.2 s before its end.
NEVER: plain centered text alone, text that only types or fades in as its only motion, bullet points without motion design, clip-art, emoji, lorem ipsum, invented facts or numbers not in the voice line.
VARIETY IS THE JOB: each scene has its own MOTION RECIPE below. Build exactly that graphic; do not reuse another scene's layout, entrance, easing or composition. Adjacent scenes must look clearly different (different layout grid, different hero shape, different direction of movement) while sharing today's colours and fonts.
Every scene needs at least 3 different kinds of motion (e.g. a shape drawing, a number counting, a camera push, a mask wipe, a parallax drift) — not just text appearing.

FOOTAGE SCENES: the stock video IS the hero. It must stay clearly visible: no full-frame background, no overlay darker than 35% over the whole frame;
use a local gradient or panel only behind the text. Graphics sit on top of the footage like a premium news/explainer edit.
FILL THE FRAME: the main element (headline, number, card, diagram) must be big — at least 35% of the frame height in total — and sit in the
centre band, not stuck at the top. No large empty areas; if the voice line is short, make the type huge.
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
  assignRecipes(scenes, ctx.seed || 0); // a different motion graphic for every scene
  // a few scenes per call keeps answers complete and consistent
  const batches = [];
  for (let i = 0; i < scenes.length; i += portrait ? 4 : 5) batches.push(scenes.slice(i, i + (portrait ? 4 : 5)));
  let made = 0;
  for (const batch of batches) {
    const prompt = `${CONTRACT(W, H, ctx)}\n\nHYPERFRAMES RULEBOOK (follow it; ignore its CLI/Studio/agent-workflow instructions, you only write scene files):\n${book}\n\n` +
      `Design these scenes so they flow as one film (same colours and fonts, but every scene a different layout and a different motion graphic — follow each scene's MOTION RECIPE; earlier scenes in this video used: ${scenes.filter((x) => x.recipe && !batch.includes(x) && scenes.indexOf(x) < scenes.indexOf(batch[0])).slice(-4).map((x) => x.recipe.split(":")[0]).join(", ") || "none yet"}):\n\n${batch.map((s) => brief(s, scenes.indexOf(s), { count: scenes.length })).join("\n\n")}\n\n` +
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

// Creative-director pass: Gemini LOOKS at a still of every designed scene, scores it, and redesigns the weak ones.
// frames: { [sceneId]: jpeg Buffer }. Keeps the old design if a redesign fails.
export async function reviewScenes(scenes, frames, ctx, compDir) {
  const ids = Object.keys(frames);
  if (!ids.length) return { reviewed: 0, redone: 0 };
  const [W, H] = ctx.portrait ? [1080, 1920] : [1920, 1080];
  let reviews = [];
  for (let i = 0; i < ids.length; i += 6) {
    const chunk = ids.slice(i, i + 6);
    try {
      const out = await ask(`You are the creative director of a top YouTube channel (${ctx.portrait ? "vertical Shorts" : "16:9 videos"}). Above are mid-scene stills from the edit.
Score each 1-10 against top-tier channels (Vox, Johnny Harris, ColdFusion, MKBHD Shorts). Be strict: 7 = good enough to publish.
Look for: text too small or unreadable, overlapping or cut-off text, large empty areas, footage hidden under dark layers, weak hierarchy, things in the
bottom ${ctx.portrait ? "35%" : "22%"} caption zone, broken or placeholder-looking layout, boring centered text.
Also score VARIETY and MOTION: a scene whose only motion is text appearing, that has a flat static background, or that looks like the scene next to it (same layout, same hero shape) loses 2 points. Say what motion graphic is missing.
Answer JSON: {"reviews":[{"id":"s01","score":6,"problems":"concrete fixes, e.g. headline 2x bigger, move card to centre, lighten overlay"}]}`,
        { json: true, temperature: 0.2, images: chunk.map((id) => ({ label: `SCENE ${id}: "${scenes.find((s) => s.id === id).say.replace(/\*/g, "").slice(0, 120)}"`, jpeg: frames[id] })) });
      reviews.push(...(out.reviews || []));
    } catch (e) { log("review failed:", e.message.slice(0, 150)); }
  }
  const weak = reviews.filter((r) => r.score < 7 && frames[r.id]);
  log(`review: ${reviews.map((r) => `${r.id}=${r.score}`).join(" ")} — redesigning ${weak.length}`);
  let redone = 0;
  for (const r of weak) {
    const s = scenes.find((x) => x.id === r.id);
    try {
      const out = await ask(`${CONTRACT(W, H, ctx)}\n\nThe still above is this scene mid-way. The creative director scored it ${r.score}/10: ${r.problems}\n` +
        `Redesign it to reach 9/10. Keep the same timing and words, and keep this scene's MOTION RECIPE (make it richer, do not swap it for plain text).\n\n${brief(s, scenes.indexOf(s), { count: scenes.length })}\n\nCURRENT FILE:\n${fs.readFileSync(path.join(compDir, `${s.id}.html`), "utf8")}\n\n` +
        `Answer JSON: {"html":"<template ...>...</template>"}`, { json: true, temperature: 0.7, images: [{ label: `CURRENT ${s.id}`, jpeg: frames[s.id] }] });
      if (out.html?.includes(`data-composition-id="${s.id}"`)) { fs.writeFileSync(path.join(compDir, `${s.id}.html`), harden(out.html, s.id, s.photo)); redone++; }
    } catch (e) { log("redesign failed:", s.id, e.message.slice(0, 120)); }
  }
  return { reviewed: reviews.length, redone, scores: reviews };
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
