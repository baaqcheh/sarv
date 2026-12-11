# Speech clips for scripts/asr-bench.ts: 300 random clips of 1–20 s from
# C1Tech/Persian-ASR-Benchmark, the first 150 for tuning and the rest held out.
# Downloads the benchmark (348 MB) and the Shenava Koochik model once.
#   python3 bench/asr-clips.py
import io, json, os, random, urllib.request
import numpy as np, pyarrow.parquet as pq, soundfile as sf

D = os.path.join(os.path.dirname(__file__), "data", "asr")
os.makedirs(os.path.join(D, "eval"), exist_ok=True)
UA = {"User-Agent": "dast-benchmark/0.1 (speech evaluation)"}
REV = "9c0d63563596d2fdd071554c0b0c5807c6ac448c"
MODEL = f"https://huggingface.co/Reza2kn/Shenava-Koochik-v1.0-ONNX-fp16/resolve/{REV}/"
files = {
    "bench.parquet": "https://huggingface.co/datasets/C1Tech/Persian-ASR-Benchmark/resolve/main/data/train-00000-of-00001.parquet",
    "model.onnx": MODEL + "shenava_koochik_1_0_ctc_fixed2005_len_att70_13_fp16_full_io_embedded.onnx",
    "tokens.json": MODEL + "tokens.json",
    "mel_filters.json": MODEL + "mel_filters_slaney_80x257.json",
}
for name, url in files.items():
    path = os.path.join(D, name)
    if not os.path.exists(path):
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(path, "wb") as f:
            f.write(r.read())

rows = [r for r in pq.read_table(os.path.join(D, "bench.parquet")).to_pylist()
        if 1000 <= r["Length (seconds)"] <= 20000]  # the column is in milliseconds
random.seed(2026)
meta = []
for i, r in enumerate(random.sample(rows, 300)):
    audio, sr = sf.read(io.BytesIO(r["audio"]["bytes"]), dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(1)
    if sr != 16000:
        n = int(len(audio) * 16000 / sr)
        audio = np.interp(np.linspace(0, len(audio) - 1, n), np.arange(len(audio)), audio).astype("float32")
    sf.write(os.path.join(D, "eval", f"{i:03d}.wav"), audio, 16000, subtype="PCM_16")
    meta.append({"file": f"{i:03d}.wav", "text": r["transcription"],
                 "split": "dev" if i < 150 else "test", "ms": r["Length (seconds)"]})
json.dump(meta, open(os.path.join(D, "eval", "clips.json"), "w"), ensure_ascii=False, indent=0)
print(f"{len(meta)} clips in {D}/eval")
