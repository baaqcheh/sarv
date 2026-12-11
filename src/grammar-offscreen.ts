// A dedicated worker keeps rule compilation and checking away from both the
// editor and the extension's UI/AI message handling. Termination frees its WASM
// memory after inactivity; no text or results are persisted.
let worker: Worker | undefined;
let sequence = 0;
let idle: ReturnType<typeof setTimeout> | undefined;
const pending = new Map<
  number,
  { respond: (result: any) => void; timeout: ReturnType<typeof setTimeout> }
>();
// Background replaces this English fallback with a message in the UI language.
const failure = {
  ok: false,
  error: "Local checking could not start. Reload Dast and try again.",
};
function stop() {
  clearTimeout(idle);
  worker?.terminate();
  worker = undefined;
  for (const request of pending.values()) {
    clearTimeout(request.timeout);
    request.respond(failure);
  }
  pending.clear();
}
function getWorker() {
  if (worker) return worker;
  worker = new Worker("grammar-worker.js");
  worker.onmessage = ({ data }) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    clearTimeout(request.timeout);
    request.respond(data);
    if (!pending.size) idle = setTimeout(stop, 60000);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    stop();
  };
  worker.onmessageerror = stop;
  return worker;
}
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message.target !== "grammar-offscreen") return;
  if (
    typeof message.text !== "string" ||
    message.text.length > 20000 ||
    message.language !== "fa"
  ) {
    respond(failure);
    return;
  }
  clearTimeout(idle);
  const id = ++sequence;
  pending.set(id, { respond, timeout: setTimeout(stop, 30000) });
  try {
    getWorker().postMessage({
      id,
      language: message.language,
      text: message.text,
      options: message.options,
    });
  } catch {
    stop();
  }
  return true;
});

// ---------- Speech to text ----------
// This hidden page records the microphone (Chrome allows one such page per
// extension) and hands the audio to the speech worker. Audio stays in memory
// and is dropped after transcription.
let speechWorker: Worker | undefined;
let speechSequence = 0;
const speechPending = new Map<number, (result: any) => void>();
function speech(message: object, transfer: Transferable[] = []) {
  if (!speechWorker) {
    speechWorker = new Worker("speech-worker.js");
    speechWorker.onmessage = ({ data }) => {
      if (data.type === "progress") {
        chrome.runtime
          .sendMessage({
            type: "SPEECH_PROGRESS",
            loaded: data.loaded,
            total: data.total,
          })
          .catch(() => {});
        return;
      }
      speechPending.get(data.id)?.(data);
      speechPending.delete(data.id);
    };
    speechWorker.onerror = (event) => {
      event.preventDefault();
      for (const respond of speechPending.values())
        respond({ ok: false, error: "runtime" });
      speechPending.clear();
      speechWorker = undefined;
    };
  }
  const id = ++speechSequence;
  return new Promise<any>((resolve) => {
    speechPending.set(id, resolve);
    speechWorker!.postMessage({ id, ...message }, transfer);
  });
}

/** At most two minutes per recording. */
const MAX_SECONDS = 120;
/** Audio kept after the cap until someone asks for it, then dropped. */
const KEEP_MS = 60000;
let recording:
  | {
      stream: MediaStream;
      context: AudioContext;
      chunks: Float32Array[];
      samples: number;
      tabId?: number;
      ended?: boolean;
      discard?: ReturnType<typeof setTimeout>;
    }
  | undefined;
/** Bumped by every start, stop and cancel: an older start drops its stream. */
let startToken = 0;
function release(current: NonNullable<typeof recording>) {
  current.stream.getTracks().forEach((track) => track.stop());
  void current.context.close().catch(() => {});
}
function stopRecording() {
  const current = recording;
  recording = undefined;
  if (current) {
    clearTimeout(current.discard);
    if (!current.ended) release(current);
  }
  return current;
}

async function microphone(): Promise<PermissionState> {
  try {
    return (
      await navigator.permissions.query({
        name: "microphone" as PermissionName,
      })
    ).state;
  } catch {
    return "prompt";
  }
}

async function startRecording(tabId?: number) {
  stopRecording();
  const token = ++startToken;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
  } catch (error) {
    return {
      ok: false,
      error:
        (error as Error)?.name === "NotFoundError"
          ? "no-microphone"
          : "mic-denied",
    };
  }
  // Stopped, cancelled or overtaken while the device was opening.
  if (token !== startToken) {
    stream.getTracks().forEach((track) => track.stop());
    return { ok: false, error: "cancelled" };
  }
  stopRecording();
  // The browser resamples to the model's 16 kHz.
  const context = new AudioContext({ sampleRate: 16000 });
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const current: NonNullable<typeof recording> = {
    stream,
    context,
    chunks: [],
    samples: 0,
    tabId,
  };
  recording = current;
  let lastLevel = 0;
  processor.onaudioprocess = ({ inputBuffer }) => {
    if (recording !== current || current.ended) return;
    const data = inputBuffer.getChannelData(0);
    current.chunks.push(new Float32Array(data));
    current.samples += data.length;
    const full = current.samples >= MAX_SECONDS * 16000;
    if (full) {
      // The cap is kept here, not by the page: the microphone goes off even
      // if the page that asked is gone. The audio waits briefly for a stop.
      current.ended = true;
      release(current);
      current.discard = setTimeout(() => {
        if (recording === current) recording = undefined;
      }, KEEP_MS);
    }
    const now = performance.now();
    if (now - lastLevel < 90 && !full) return;
    lastLevel = now;
    let sum = 0;
    for (const sample of data) sum += sample * sample;
    chrome.runtime
      .sendMessage({
        type: "SPEECH_LEVEL",
        level: Math.min(1, Math.sqrt(sum / data.length) * 6),
        seconds: current.samples / 16000,
        full,
      })
      .catch(() => {});
  };
  source.connect(processor);
  processor.connect(context.destination);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message.target !== "speech-offscreen") return;
  (async () => {
    switch (message.op) {
      case "status": {
        const status = await speech({ type: "status" });
        return {
          ...status,
          microphone: await microphone(),
          recording: !!recording,
        };
      }
      case "download":
        return speech({ type: "download" });
      case "delete":
        return speech({ type: "delete" });
      case "start":
        return startRecording(message.tabId);
      case "cancel":
        startToken++;
        stopRecording();
        return { ok: true };
      case "stop": {
        startToken++;
        const done = stopRecording();
        if (!done || done.samples < 16000 * 0.3)
          return { ok: false, error: "too-short" };
        const audio = new Float32Array(done.samples);
        let at = 0;
        for (const chunk of done.chunks) {
          audio.set(chunk.subarray(0, done.samples - at), at);
          at += chunk.length;
          if (at >= done.samples) break;
        }
        return speech(
          {
            type: "transcribe",
            audio,
            englishInLatin: message.englishInLatin === true,
          },
          [audio.buffer],
        );
      }
      default:
        return { ok: false, error: "unknown" };
    }
  })().then(respond, () => respond({ ok: false, error: "runtime" }));
  return true;
});
