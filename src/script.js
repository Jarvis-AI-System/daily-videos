import { ask } from "./gemini.js";
import { readFeeds, readArticle } from "./research.js";
import { log } from "./util.js";

const today = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

// Step 1: decide what today's video is about, and gather the facts for it.
export async function research(ch, history) {
  const done = history.slice(-60).map((h) => `- ${h.title}`).join("\n") || "(none yet)";

  if (ch.mode === "news") {
    const items = await readFeeds(ch.feeds, { hours: ch.newsHours || 48 });
    log(`research: ${items.length} fresh feed items`);
    if (items.length < 3) throw new Error("Too few fresh news items from the feeds");
    const usedLinks = new Set(history.flatMap((h) => h.links || []));
    const fresh = items.filter((i) => !usedLinks.has(i.link));
    const list = fresh.map((i, n) => `${n}. [${i.source}] ${i.title} — ${i.summary.slice(0, 200)}`).join("\n");
    let pick = await ask(
      `You are the editor of the YouTube channel "${ch.name}". ${ch.audience}\n` +
      `Today is ${today()}. From these fresh stories pick the ${ch.stories || 5} that matter most to the viewers ` +
      `(real launches, big releases, major research, money moves). Skip duplicates, opinion pieces and deals/coupons.\n` +
      `Already covered recently (avoid repeating):\n${done}\n\nStories:\n${list}\n\n` +
      `Answer JSON: {"picks":[index numbers in the order to present them],"theme":"one line: what ties today together"}`,
      { json: true, temperature: 0.3 });
    if (Array.isArray(pick) && pick[0] && typeof pick[0] === "object" && !("index" in pick[0])) pick = pick[0];
    const raw = Array.isArray(pick) ? pick : pick.picks || pick.indices || Object.values(pick).find(Array.isArray) || [];
    const chosen = raw.map((x) => fresh[parseInt(typeof x === "object" ? x.index ?? x.id : x, 10)]).filter(Boolean).slice(0, ch.stories || 5);
    if (chosen.length < Math.min(2, ch.stories || 5)) throw new Error(`Story picking failed: ${JSON.stringify(pick).slice(0, 200)}`);
    pick.theme ||= chosen.map((c) => c.title).join(" / ");
    for (const it of chosen) it.text = await readArticle(it.link);
    return { theme: pick.theme, sources: chosen };
  }

  // Evergreen channels (finance explainers, general knowledge, stories): the brain picks a new topic.
  const idea = await ask(
    `You plan videos for the YouTube channel "${ch.name}". ${ch.audience}\nToday is ${today()}.\n` +
    `Topic ideas the channel likes: ${ch.topicHints}\n` +
    `Already made (never repeat or closely overlap):\n${done}\n\n` +
    `Pick ONE new topic with a strong curiosity hook that people actually search for. ` +
    `Answer JSON: {"topic":"...","angle":"what makes it interesting","facts":["8-15 solid, checkable facts you are sure of"]}`,
    { json: true, temperature: 1.0 });
  return { theme: `${idea.topic} — ${idea.angle}`, facts: idea.facts, sources: [] };
}

// Step 2: write the spoken script plus title, description, tags and thumbnail text.
const TYPES = `SCENE TYPES (pick the one that shows the sentence best; vary them, never the same type 3 times in a row):
- "title":    {"kicker": "2-3 words", "headline": "max 7 words"}  — opening hook, chapter openers
- "kinetic":  {"text": "max 9 words, wrap 1-2 key words in *stars*"} — punchy statements
- "stat":     {"value": "a number from the material, e.g. \\"$80\\", \\"40%\\", \\"2.5M\\"", "label": "max 5 words", "context": "max 10 words"} — ONLY when a real number is in the material
- "newscard": {"source": "outlet or company", "tag": "BREAKING|NEW|UPDATE|RESEARCH", "headline": "max 14 words"} — introducing a story
- "list":     {"title": "max 5 words", "items": ["2-5 items, max 6 words each"]}
- "compare":  {"left": {"label": "...", "value": "short"}, "right": {"label": "...", "value": "short"}} — before/after, A vs B
- "quote":    {"quote": "max 20 words, a real quote from the material", "by": "who said it"}
- "chart":    {"title": "max 5 words", "bars": [{"label": "short", "value": number, "unit": "% or M or $ etc"}]} — 2-6 real numbers only
- "timeline": {"title": "max 5 words", "events": [{"when": "date/year", "what": "max 6 words"}]} — 3-5 events
- "footage":  {"query": "2-4 word stock video search, concrete and visual", "label": "max 6 words"} — real-world moments (people, places, products)
- "outro":    {"text": "max 7 words"} — last scene only
EVERY scene ALSO has "media" and "query":
- "media": "video" (real stock footage plays full-screen behind the graphics), "photo" (a stock photo the designer can use) or "none" (pure motion graphics).
  Aim for about 60% "video", 25% "photo", 15% "none" ("none" suits numbers, charts, lists, quotes). Never two "none" in a row.
- "query": 2-4 plain English words a stock site would match, concrete and visual (e.g. "server room lights", "person typing laptop", "city skyline night"). Never brand names or people's names (stock sites don't have them).`;

// Step 2: write the spoken script, scene designs, title, description, tags and thumbnail text.
export async function writeScript(ch, res, minutes) {
  const short = ch.format === "short";
  const words = short ? 130 : Math.round(minutes * 150);
  const material = res.sources.length
    ? res.sources.map((s, i) => `STORY ${i + 1}: ${s.title} (${s.source}, ${s.link})\n${s.text || s.summary}`).join("\n\n")
    : `TOPIC: ${res.theme}\nFACTS:\n- ${res.facts.join("\n- ")}`;
  const perStory = res.sources.length ? Math.round((words - 80) / res.sources.length) : 0;

  let feedback = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const out = await ask(
      `Write a YouTube ${short ? "Short (vertical 9:16, 45-55 seconds, ONE story or ONE fact, fast and punchy)" : "video (16:9)"} for the channel "${ch.name}" (show: ${ch.show || ch.name}).\n` +
      `${ch.audience}\nStyle: ${ch.style}\nLanguage of narration: ${ch.language}.\nToday is ${today()}.\n` +
      `LENGTH: ${words} spoken words in total (count them).${perStory && !short ? ` Each story section must have about ${perStory} words across 4-8 scenes.` : ""}\n${feedback}\n` +
      `RULES:\n- Use ONLY facts found in the material below. Never invent numbers, quotes, dates or names.\n` +
      `- Scene 1 is a hook that makes people stay${short ? " (first 2 seconds decide everything)" : "; say what they will get"}. No "Hey guys", no "welcome back".\n` +
      `- Plain spoken English, short sentences. Each scene's "say" is 1-3 sentences (12-35 words). Explain jargon in a few words.\n` +
      `- End with a one-line takeaway and a short natural ask to ${short ? "follow" : "subscribe"} (last scene type "outro").\n` +
      `- No financial advice (never tell viewers to buy or sell anything).\n\n${TYPES}\n\n` +
      `MATERIAL:\n${material}\n\n` +
      `Answer JSON exactly like this:\n{\n` +
      ` "title": "click-worthy but honest title, max ${short ? 70 : 85} characters, leads with the biggest story or idea; never starts with the channel name or a date",\n` +
      ` "thumbnail": {"headline": "2-4 BIG WORDS naming the biggest story/idea (a name, number or surprise), never generic", "sub": "max 5 words", "query": "2-4 word stock photo search for the background"},\n` +
      ` "description": "2 short paragraphs for YouTube search: what the video covers, keywords used naturally. No links, no hashtags, no < or > characters.",\n` +
      ` "tags": ["12-18 search tags, most specific first"],\n` +
      ` "hashtags": ["#three", "#hashtags", "#max"],\n` +
      ` "sections": [ {"heading": "chapter name, max 5 words", "scenes": [ {"say": "spoken words", "type": "one of the scene types", "media": "video|photo|none", "query": "stock search", ...that type's fields } ] } ]\n}\n` +
      (short ? `Use 1 section with 11-14 scenes. Each scene is ONE short beat of 6-12 spoken words (about 3 seconds) so the picture changes every ~3 s. Use at least 5 different scene types, and never the same type twice in a row.` : `Use ${res.sources.length ? "one section per story plus an intro and an outro section" : "5-7 sections"}.`),
      { json: true, temperature: 0.7 });

    const scenes = (out.sections || []).flatMap((s) => (s.scenes || []).filter((sc) => sc.say).map((sc) => ({ ...sc, heading: s.heading })));
    const spoken = scenes.reduce((n, s) => n + s.say.split(/\s+/).length, 0);
    const types = scenes.reduce((m, s) => ((m[s.type] = (m[s.type] || 0) + 1), m), {});
    log(`script try ${attempt}: "${out.title}" — ${out.sections?.length} chapters, ${scenes.length} scenes, ${spoken}/${words} words, types ${JSON.stringify(types)}`);
    if (scenes.length >= 3 && spoken >= words * (short ? 0.7 : 0.8)) return { ...out, scenes };
    feedback = `IMPORTANT: your last draft had only ${spoken} words. It MUST reach about ${words} words: give each story more scenes (what happened, details, why it matters, what's next).`;
    if (attempt === 3 && scenes.length >= 3) return { ...out, scenes };
  }
  throw new Error("Script came back too short");
}
