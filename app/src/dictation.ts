/**
 * Persian dictation on the device: Sarv's speech worker and model, the same
 * as the extension's. Audio never leaves the device.
 */
import { serverUrl } from "./api";

export const MAX_SECONDS = 120;
let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, (data: any) => void>();
let onProgress: ((loaded: number, total: number) => void) | undefined;
/** Live dictation's text so far, by stream. */
const partials = new Map<number, (text: LiveText) => void>();
let nextStream = 0;

export interface LiveText {
  /** Words that will not change. */
  stable: string;
  /** Everything heard so far; its last words may still change. */
  text: string;
}

/** The apps and the server's website take the model from Sarv's own server.
 * The static website has none: its worker downloads the pinned file from
 * Hugging Face (size and SHA-256 checked there). */
const mirror = () =>
  SARV_STATIC
    ? ""
    : new URL(`${serverUrl()}/models/koochik.onnx`, location.href).href;

/** Whether the server has the model to download. */
export async function modelOnServer() {
  if (SARV_STATIC) return true;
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
  partials.clear();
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
    if (data.type === "partial") return partials.get(data.stream)?.(data);
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };
  return worker;
}

async function ask(
  message: object,
  transfer: Transferable[] = [],
  timeout?: number,
): Promise<any> {
  const target = await getWorker();
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer =
      timeout === undefined
        ? undefined
        : setTimeout(() => {
            pending.delete(id);
            reject(new Error("timeout"));
          }, timeout);
    pending.set(id, (data) => {
      clearTimeout(timer);
      if (data.ok) resolve(data);
      else reject(new Error(data.error));
    });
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
  /** Transcribes while the person speaks: `push` each piece of audio as it
   * is recorded; `partial` hears the text so far about once a second. */
  async live(
    englishInLatin: boolean,
    partial: (text: LiveText) => void,
  ): Promise<LiveTranscription> {
    const stream = ++nextStream;
    const target = await getWorker();
    partials.set(stream, partial);
    // The worker answers at once. A worker older than this page (cached
    // separately) never answers at all; then dictation is one-shot.
    await ask({ type: "stream-start", stream, englishInLatin }, [], 3000).catch(
      (error) => {
        partials.delete(stream);
        throw error;
      },
    );
    let open = true;
    return {
      push(audio) {
        if (open && worker === target)
          target.postMessage({ type: "stream-audio", stream, audio });
      },
      async stop() {
        open = false;
        try {
          const { text } = await ask({ type: "stream-stop", stream });
          return text as string;
        } finally {
          partials.delete(stream);
        }
      },
      cancel() {
        open = false;
        partials.delete(stream);
        if (worker === target)
          target.postMessage({ type: "stream-cancel", stream });
      },
    };
  },
};

export interface LiveTranscription {
  push(audio: Float32Array): void;
  /** The finished text: the same as transcribing the whole recording. */
  stop(): Promise<string>;
  cancel(): void;
}

export interface Recording {
  stop(): Promise<Float32Array>;
  cancel(): void;
}

/** Records 16 kHz mono until stopped, or for two minutes at most. `audio`
 * hears each piece as it is recorded. */
export async function record(
  level: (value: number) => void,
  capped: () => void,
  audio?: (piece: Float32Array) => void,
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
    const piece = new Float32Array(input);
    chunks.push(piece);
    length += input.length;
    audio?.(piece);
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
