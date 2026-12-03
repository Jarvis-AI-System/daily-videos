"""Kokoro voice (free, runs on the GitHub computer). Loads the model once and voices every scene.
usage: python kokoro_tts.py jobs.json   (jobs.json = {"model","voices","voice","speed","lang","items":[{"text","out"}]})
prints one JSON line per item: {"out": ..., "seconds": ...}
"""
import json, sys
import soundfile as sf
from kokoro_onnx import Kokoro

job = json.load(open(sys.argv[1], encoding="utf-8"))
k = Kokoro(job["model"], job["voices"])
for it in job["items"]:
    samples, rate = k.create(it["text"], voice=job["voice"], speed=float(job.get("speed", 1.0)), lang=job.get("lang", "en-us"))
    sf.write(it["out"], samples, rate)
    print(json.dumps({"out": it["out"], "seconds": len(samples) / rate}), flush=True)
