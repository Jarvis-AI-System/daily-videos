import fs from "node:fs";
import path from "node:path";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { duration, retry } from "./util.js";

// Free Microsoft Edge voices. One mp3 per scene, so captions and pictures line up with the voice exactly.
export async function speak(text, voice, outFile, rate = "+0%") {
  await retry(async () => {
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const dir = outFile + ".d";
      fs.mkdirSync(dir, { recursive: true });
      const { audioFilePath } = await tts.toFile(dir, text, { rate });
      fs.renameSync(audioFilePath, outFile);
      fs.rmSync(dir, { recursive: true, force: true });
    } finally {
      tts.close();
    }
  }, 4, 3000);
  return duration(outFile);
}

export async function voiceAll(scenes, ch, dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < scenes.length; i++) {
    const f = path.join(dir, `s${String(i).padStart(3, "0")}.mp3`);
    scenes[i].audio = f;
    scenes[i].dur = await speak(scenes[i].say, ch.voice, f, ch.voiceRate || "+0%");
  }
}
