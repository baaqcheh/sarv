# Neyshekar (CC0, crowdsourced read Persian speech) as a second speech set for
# scripts/asr-bench.ts:
#   python3 bench/asr-neyshekar.py
#   npx tsx scripts/asr-bench.ts --set neyshekar --logits
#   npx tsx scripts/asr-bench.ts --set neyshekar --split test
# Uses the official test split (2,149 clips, 30 speakers, none of them in
# Neyshekar's train split), pinned to one dataset revision. Dast's speech model
# (Shenava Koochik) lists no Neyshekar data among its training sources.
# Clips longer than the model's 20 s window are left out, as in asr-clips.py.
import io, json, os, urllib.request
import pyarrow.parquet as pq, soundfile as sf

D = os.path.join(os.path.dirname(__file__), "data")
OUT = os.path.join(D, "asr", "neyshekar")
SRC = os.path.join(D, "neyshekar")
os.makedirs(OUT, exist_ok=True)
os.makedirs(SRC, exist_ok=True)
UA = {"User-Agent": "dast-benchmark/0.1 (speech evaluation)"}
REV = "781130530b8e229699122d4eba89721d1e5e521a"
BASE = f"https://huggingface.co/datasets/shekar-ai/Neyshekar/resolve/{REV}/data/"
shards = [f"test-{i:05d}-of-00004.parquet" for i in range(4)]
for name in shards:
    path = os.path.join(SRC, name)
    if not os.path.exists(path):
        with urllib.request.urlopen(urllib.request.Request(BASE + name, headers=UA)) as r, open(path, "wb") as f:
            f.write(r.read())

meta, skipped = [], 0
for name in shards:
    for r in pq.read_table(os.path.join(SRC, name)).to_pylist():
        if not 1 <= r["duration"] <= 20:
            skipped += 1
            continue
        audio, sr = sf.read(io.BytesIO(r["audio"]["bytes"]), dtype="int16")
        if sr != 16000 or audio.ndim != 1:
            raise SystemExit(f"clip {r['id']}: expected 16 kHz mono, got {sr} Hz {audio.shape}")
        file = f"{r['id']:06d}.wav"
        sf.write(os.path.join(OUT, file), audio, 16000, subtype="PCM_16")
        meta.append({"file": file, "text": r["text"], "split": "test",
                     "speaker": r["speaker_id"], "ms": round(r["duration"] * 1000)})
meta.sort(key=lambda m: m["file"])
json.dump(meta, open(os.path.join(OUT, "clips.json"), "w"), ensure_ascii=False, indent=0)
print(f"{len(meta)} clips in {OUT} ({skipped} outside 1–20 s left out)")
