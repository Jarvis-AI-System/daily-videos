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
    if (chosen.length < 2) throw new Error(`Story picking failed: ${JSON.stringify(pick).slice(0, 200)}`);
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
export async function writeScript(ch, res, minutes) {
  const words = Math.round(minutes * 150);
  const material = res.sources.length
    ? res.sources.map((s, i) => `STORY ${i + 1}: ${s.title} (${s.source}, ${s.link})\n${s.text || s.summary}`).join("\n\n")
    : `TOPIC: ${res.theme}\nFACTS:\n- ${res.facts.join("\n- ")}`;

  const out = await ask(
    `Write a YouTube ${ch.format === "short" ? "Short (vertical, under 58 seconds)" : "video"} for the channel "${ch.name}".\n` +
    `${ch.audience}\nStyle: ${ch.style}\nLanguage of narration: ${ch.language}.\nToday is ${today()}.\n` +
    `Length: about ${words} spoken words in total.\n\n` +
    `RULES:\n- Use ONLY facts found in the material below. Never invent numbers, quotes, dates or names.\n` +
    `- First scene is a hook that makes people stay; say what they will get. No "Hey guys", no "welcome back".\n` +
    `- Plain spoken English, short sentences, one idea per scene. Explain jargon in a few words.\n` +
    `- End with a one-line takeaway and a short natural ask to subscribe.\n` +
    `- No financial advice (never tell viewers to buy or sell anything).\n\n` +
    `MATERIAL:\n${material}\n\n` +
    `Answer JSON exactly like this:\n{\n` +
    ` "title": "click-worthy but honest YouTube title, max 85 characters, leads with the single biggest story or idea; never starts with the channel name or a date",\n` +
    ` "thumbnail": {"headline": "2-4 BIG WORDS naming the biggest story/idea (a name, number or surprise), never generic like 'AI news today'", "sub": "max 5 words", "query": "2-4 word stock photo search for the background"},\n` +
    ` "description": "2 short paragraphs for YouTube search: what the video covers, keywords used naturally. No links, no hashtags, no < or > characters.",\n` +
    ` "tags": ["12-18 search tags, most specific first"],\n` +
    ` "hashtags": ["#three", "#hashtags", "#max"],\n` +
    ` "sections": [ {"heading": "chapter name, max 5 words", "scenes": [ {"say": "1-2 spoken sentences", "show": "2-5 words of on-screen text", "query": "2-4 word stock VIDEO search showing this scene, concrete and visual"} ] } ]\n}\n` +
    `Use ${res.sources.length ? "one section per story plus an intro and an outro section" : "4-7 sections"}.`,
    { json: true, temperature: 0.7 });

  const scenes = (out.sections || []).flatMap((s) => (s.scenes || []).map((sc) => ({ ...sc, heading: s.heading })));
  if (scenes.length < 3) throw new Error("Script came back too short");
  const spoken = scenes.reduce((n, s) => n + s.say.split(/\s+/).length, 0);
  log(`script: "${out.title}" — ${out.sections.length} chapters, ${scenes.length} scenes, ${spoken} words`);
  return { ...out, scenes };
}
