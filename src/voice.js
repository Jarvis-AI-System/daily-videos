import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { ROOT, duration, retry, run, log } from "./util.js";

// Voice: Kokoro (natural, free, on the GitHub computer) when its model is present; Microsoft Edge voices otherwise.
const KOKORO_DIR = process.env.KOKORO_DIR || path.join(os.homedir(), ".cache", "kokoro");

async function edge(text, voice, outFile, rate = "+0%") {
  await retry(async () => {
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const dir = outFile + ".d";
      fs.mkdirSync(dir, { recursive: true });
      const { audioFilePath } = await tts.toFile(dir, text, { rate });
      fs.renameSync(audioFilePath, outFile);
      fs.rmSync(dir, { recursive: true, force: true });
    } finally { tts.close(); }
  }, 4, 3000);
  return duration(outFile);
}

async function kokoro(scenes, ch, dir) {
  const model = path.join(KOKORO_DIR, "kokoro-v1.0.onnx"), voices = path.join(KOKORO_DIR, "voices-v1.0.bin");
  if (!fs.existsSync(model) || !fs.existsSync(voices)) return false;
  const job = path.join(dir, "kokoro-job.json");
  const items = scenes.map((s, i) => ({ text: s.say.replace(/\*/g, ""), out: path.join(dir, `s${String(i).padStart(3, "0")}.wav`) }));
  fs.writeFileSync(job, JSON.stringify({ model, voices, voice: ch.kokoroVoice, speed: ch.kokoroSpeed || 1.0, lang: ch.kokoroLang || "en-us", items }));
  try {
    const py = process.platform === "win32" ? "python" : "python3";
    const out = await run(py, [path.join(ROOT, "src/hf/kokoro_tts.py"), job]);
    const got = out.trim().split("\n").map((l) => JSON.parse(l));
    got.forEach((g, i) => { scenes[i].audio = g.out; scenes[i].voice = g.seconds; });
    return true;
  } catch (e) {
    log("kokoro failed, using Edge voice:", e.message.slice(0, 300));
    return false;
  }
}

export async function voiceAll(scenes, ch, dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (ch.kokoroVoice && (await kokoro(scenes, ch, dir))) { log(`voice: Kokoro ${ch.kokoroVoice}`); return; }
  for (let i = 0; i < scenes.length; i++) {
    const f = path.join(dir, `s${String(i).padStart(3, "0")}.mp3`);
    scenes[i].audio = f;
    scenes[i].voice = await edge(scenes[i].say.replace(/\*/g, ""), ch.voice, f, ch.voiceRate || "+0%");
  }
  log(`voice: Edge ${ch.voice}`);
}
