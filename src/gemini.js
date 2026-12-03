import { log, sleep } from "./util.js";

// Free Gemini models, tried in order. A busy model (503) or used-up quota (429) moves on to the next.
function models() {
  const list = [process.env.GEMINI_MODEL, "gemini-2.5-flash", "gemini-3-flash-preview", "gemini-flash-latest", "gemini-2.5-flash-lite"];
  return [...new Set(list.filter(Boolean))];
}

// images: optional list of { label, jpeg: Buffer } shown to the model before the prompt
export async function ask(prompt, { json = false, temperature = 0.8, images = [] } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is missing");
  const parts = images.flatMap((im) => [{ text: im.label }, { inline_data: { mime_type: "image/jpeg", data: im.jpeg.toString("base64") } }]);
  const body = {
    contents: [{ role: "user", parts: [...parts, { text: prompt }] }],
    generationConfig: { temperature, maxOutputTokens: 65536, ...(json ? { responseMimeType: "application/json" } : {}) },
  };
  let lastErr;
  for (let round = 0; round < 3; round++) {
    for (const model of models()) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const data = await res.json();
        if (!res.ok) throw new Error(`${model} ${res.status}: ${data?.error?.message?.slice(0, 120)}`);
        const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
        if (!text) throw new Error(`${model}: empty answer (${data.candidates?.[0]?.finishReason})`);
        if (!json) return text;
        const parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
        // Every caller wants one object; models sometimes wrap it in a one-item list.
        return Array.isArray(parsed) && parsed.length === 1 && typeof parsed[0] === "object" ? parsed[0] : parsed;
      } catch (e) {
        lastErr = e;
        log("gemini:", e.message);
      }
    }
    await sleep(15000 * (round + 1));
  }
  throw lastErr;
}
