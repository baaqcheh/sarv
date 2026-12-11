/**
 * Persian dictation on the device: Dast's speech worker and model, the same
 * as the extension's. Audio never leaves the device.
 */
import { serverUrl } from "./api";

export const MAX_SECONDS = 120;
let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, (data: any) => void>();
let onProgress: ((loaded: number, total: number) => void) | undefined;

/** The apps and the server's website take the model from Dast's own server.
 * The static website has none: its worker downloads the pinned file from
 * Hugging Face (size and SHA-256 checked there). */
const mirror = () =>
  DAST_STATIC
    ? ""
    : new URL(`${serverUrl()}/models/koochik.onnx`, location.href).href;

/** Whether the server has the model to download. */
export async function modelOnServer() {
  if (DAST_STATIC) return true;
  try {
    return (await fetch(mirror(), { method: "HEAD" })).ok;
  } catch {
    return false;
  }
}

let workerModel = "";

function failAll(error: string) {
  for (const settle of pending.values()) settle({ ok: false, error });
  pending.clear();
}

async function getWorker() {
  const model = mirror();
  // A new server address (apps) gets a worker that downloads from it.
  if (worker && workerModel === model) return worker;
  worker?.terminate();
  failAll("restarted");
  workerModel = model;
  worker = new Worker(
    model
      ? `speech-worker.js?model=${encodeURIComponent(model)}`
      : "speech-worker.js",
  );
  // A worker that fails to start or dies must not leave callers waiting.
  const fail = (event?: Event) => {
    event?.preventDefault();
    worker?.terminate();
    worker = undefined;
    failAll("worker");
  };
  worker.onerror = fail;
  worker.onmessageerror = fail;
  worker.onmessage = ({ data }) => {
    if (data.type === "progress") return onProgress?.(data.loaded, data.total);
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };
  return worker;
}

async function ask(
  message: object,
  transfer: Transferable[] = [],
): Promise<any> {
  const target = await getWorker();
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (data) =>
      data.ok ? resolve(data) : reject(new Error(data.error)),
    );
    target.postMessage({ id, ...message }, transfer);
  });
}

export const speech = {
  status: () =>
    ask({ type: "status" }) as Promise<{ ready: boolean; backend: string }>,
  download(progress: (loaded: number, total: number) => void) {
    onProgress = progress;
    return ask({ type: "download" }).finally(() => (onProgress = undefined));
  },
  remove: () => ask({ type: "delete" }),
  transcribe: (audio: Float32Array, englishInLatin = false) =>
    ask({ type: "transcribe", audio, englishInLatin }, [
      audio.buffer,
    ]) as Promise<{
      text: string;
      seconds: number;
      backend: string;
    }>,
};

export interface Recording {
  stop(): Promise<Float32Array>;
  cancel(): void;
}

/** Records 16 kHz mono until stopped, or for two minutes at most. */
export async function record(
  level: (value: number) => void,
  capped: () => void,
): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  let context: AudioContext | undefined;
  let source: MediaStreamAudioSourceNode;
  let processor: ScriptProcessorNode;
  try {
    // The browser resamples to the model's 16 kHz.
    context = new AudioContext({ sampleRate: 16000 });
    source = context.createMediaStreamSource(stream);
    processor = context.createScriptProcessor(4096, 1, 1);
  } catch (error) {
    // Never leave the microphone on after a failed start.
    for (const track of stream.getTracks()) track.stop();
    void context?.close();
    throw error;
  }
  const chunks: Float32Array[] = [];
  let length = 0;
  let finished = false;
  const release = () => {
    if (finished) return;
    finished = true;
    processor.disconnect();
    source.disconnect();
    for (const track of stream.getTracks()) track.stop();
    void context!.close();
  };
  processor.onaudioprocess = (event) => {
    if (finished) return;
    const input = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));
    length += input.length;
    let peak = 0;
    for (const sample of input) peak = Math.max(peak, Math.abs(sample));
    level(Math.min(1, peak * 2.5));
    if (length >= MAX_SECONDS * 16000) {
      release();
      capped();
    }
  };
  source.connect(processor);
  processor.connect(context.destination);
  return {
    async stop() {
      release();
      const audio = new Float32Array(length);
      let at = 0;
      for (const chunk of chunks) {
        audio.set(chunk, at);
        at += chunk.length;
      }
      return audio;
    },
    cancel: release,
  };
}
