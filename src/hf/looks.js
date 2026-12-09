// Variety engine. Every video gets (1) one LOOK for the whole film, different from yesterday's, and
// (2) a different MOTION RECIPE for every scene, never the same one twice in a row.
// Pure functions, no randomness at render time: the same day + channel always gives the same pick.

export const LOOKS = [
  { name: "neon-night", bg: "blobs", colors: { background: ["#070b1a", "#1a0f3d"], accent: "#00e5ff", accent2: "#ff3d81", accent3: "#7c4dff" },
    feel: "glowing neon on deep navy, soft bloom, glass panels, fast snappy springs" },
  { name: "paper-editorial", bg: "stripes", colors: { background: ["#f4efe6", "#e4dccb"], accent: "#e63946", accent2: "#111111", accent3: "#2a6f97" },
    feel: "warm newsprint cream, ink-black type, red marker highlights, hard shadows, cut-paper wipes, confident and quick" },
  { name: "sunset-heat", bg: "spotlight", colors: { background: ["#1b0a2a", "#5a1235"], accent: "#ffb703", accent2: "#fb5607", accent3: "#ff006e" },
    feel: "hot gradients, big rounded shapes, bouncy overshoot, warm light sweeps" },
  { name: "terminal-green", bg: "rings", colors: { background: ["#020a06", "#07261a"], accent: "#39ff88", accent2: "#c6ff00", accent3: "#00b3a4" },
    feel: "hacker-HUD: thin mono-style lines, scanning rings, data readouts, crisp linear motion with sharp stops" },
  { name: "ice-clinical", bg: "rings", colors: { background: ["#eaf3ff", "#cfe3ff"], accent: "#0057ff", accent2: "#00c2a8", accent3: "#6c5ce7" },
    feel: "bright clean lab look, white cards with soft shadows, thin blue lines, smooth ease-in-out, calm precision" },
  { name: "brutalist-pop", bg: "stripes", colors: { background: ["#ffe600", "#ffd000"], accent: "#000000", accent2: "#ff2e63", accent3: "#2d00f7" },
    feel: "bold yellow, thick black outlines, offset hard shadows, sticker shapes, slams and snaps, loud and playful" },
  { name: "deep-ocean", bg: "blobs", colors: { background: ["#001d3d", "#003566"], accent: "#ffc300", accent2: "#00f5d4", accent3: "#9b5de5" },
    feel: "deep blue depth, slow parallax layers, floating particles, gold highlights, cinematic push-ins" },
  { name: "mono-crimson", bg: "spotlight", colors: { background: ["#0b0b0f", "#1c1c24"], accent: "#ff1744", accent2: "#ffffff", accent3: "#8d99ae" },
    feel: "black and white with one red accent, trailer-style: huge type, hard cuts, light sweeps, tension" },
];

// hero motion graphics for scenes that have no footage under them
export const RECIPES = [
  "COUNTER: a huge number that counts up while a radial progress ring draws around it and a unit label slides in.",
  "BAR RACE: 3-5 horizontal or vertical bars that grow from zero with staggered easing, values counting on the bar ends, winner bar glows.",
  "LINE DRAW: an axis plus a line chart that draws itself with a glowing end dot, area fill under it, and a callout pinned to the peak.",
  "SPLIT VERSUS: the frame splits into two panels that slide in from opposite sides, a VS badge slams between them, each side builds its own stat.",
  "TIMELINE: a line that draws across/down the frame, nodes pop on it one by one with date + label cards alternating sides, camera pans along.",
  "NETWORK MAP: a dot-grid or node graph with pulsing pings and arcs that draw between points; one node enlarges to carry the key word.",
  "WORD SLAM: kinetic typography, each key word slams in with scale + rotation at its spoken moment, one word gets a masked colour wipe, others dim.",
  "CARD FAN: 3-4 layered cards that fan out / flip in 3D (rotateY) with clear hierarchy: one hero card forward, others behind and smaller.",
  "SHAPE WIPE: a big geometric shape (circle, diagonal band, bars) expands via clip-path to reveal the headline, then settles into a frame around it.",
  "ICON ORBIT: inline-SVG icons built from strokes that draw themselves, orbiting or arranged around a central bold label, each popping on its word.",
  "DEVICE MOCKUP: a phone or browser window frame slides in with a fake UI built from shapes, an animated cursor/tap, notification pills popping out.",
  "PARALLAX DEPTH: 3 depth layers of big shapes and type moving at different speeds with a slow camera push-in; the headline sits in the middle layer.",
  "MARQUEE STACK: horizontal strips of keywords scrolling in opposite directions behind one giant word that locks in on the beat.",
  "DONUT SPLIT: a donut or pie chart whose segments draw one after another with percentages flying out to labelled legend chips.",
  "FLOWCHART: 3-4 rounded nodes connected by arrows that draw, data dots travelling along the arrows, final node highlights.",
  "QUOTE CARD: an oversized quotation glyph, the quote revealing line by line with masks, a speaker chip and an underline sweep.",
  "CHECKLIST: rows that tick off with a springy check mark and strike or colour change, a progress bar filling at the top.",
  "GAUGE: a half-circle meter with a needle that swings past a threshold, zones colouring red/amber/green, number readout counting.",
];

// graphics that sit ON TOP of stock footage (the footage stays the hero)
export const OVERLAYS = [
  "LOWER-THIRD: a label bar sliding in with a colour tab and a thin line that draws, a second line of detail following.",
  "CALLOUT: a tracking-style bracket box drawing itself around part of the picture with a leader line to a label card.",
  "STAT BADGE: a big number badge popping in a corner zone with a counting animation and a pulse ring, footage clear behind it.",
  "SIDE PANEL: a translucent panel sliding in from one side holding 2-3 key points that stagger in, footage still visible on the other side.",
  "KEYWORD PUNCH: one huge word punching in over the footage with a masked wipe and a shadow, then shrinking to a corner tag.",
  "SPLIT REVEAL: the footage is first shown in a framed window, then the frame expands to full while graphics slide around its edges.",
];

// indexes into RECIPES that suit each writer scene type (soft preference, not a rule)
const TYPE_PREFS = {
  stat: [0, 1, 2, 13, 17],
  chart: [1, 2, 13, 17],
  compare: [3, 7, 17],
  timeline: [4, 14],
  list: [16, 7, 9, 14],
  quote: [15, 6],
  newscard: [10, 7, 11, 8],
  kinetic: [6, 12, 8],
  title: [8, 11, 6, 12],
  outro: [8, 9, 6],
};

function hash(str) {
  let h = 2166136261;
  for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Same day + same channel = same look. Consecutive days always differ (step 3 is never 0 mod 8),
// and two channels on the same day get different looks (different channel offset).
export function pickLook(channelId, now = Date.now()) {
  const day = Math.floor(now / 864e5);
  const offset = 1 + (hash(channelId) % (LOOKS.length - 1));
  return LOOKS[(day * 3 + offset) % LOOKS.length];
}

// Give every scene its own motion recipe: never one used in the last 4 scenes, preferring ones that suit the scene type.
export function assignRecipes(scenes, seed = 0) {
  const recent = [];
  scenes.forEach((s, i) => {
    const overlay = !!s.clip;
    const pool = overlay ? OVERLAYS : RECIPES;
    const pref = overlay ? [] : (TYPE_PREFS[s.type] || []);
    const order = pool.map((_, k) => k).sort((a, b) => ((a * 7 + i * 5 + seed) % pool.length) - ((b * 7 + i * 5 + seed) % pool.length));
    const ranked = [...order.filter((k) => pref.includes(k)), ...order.filter((k) => !pref.includes(k))];
    const key = (k) => (overlay ? "o" : "r") + k;
    const window = overlay ? 2 : 4;
    const pick = ranked.find((k) => !recent.slice(-window).includes(key(k))) ?? ranked[0];
    recent.push(key(pick));
    s.recipe = pool[pick];
  });
  return scenes;
}
