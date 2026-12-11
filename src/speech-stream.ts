/**
 * Live dictation: the words appear while the person is still speaking.
 *
 * The model hears audio in windows of WINDOW_SAMPLES. A window is cut at the
 * quietest moment of its last three seconds, and that cut depends only on
 * audio already recorded, so a window is final as soon as more audio than
 * one window has arrived after it. Those windows are transcribed once and
 * kept; only the unfinished tail (at most one window) is heard again on
 * each update. The finished text is built from exactly the windows the
 * one-shot transcription uses, so it is the same text.
 */
import { SAMPLE_RATE, WINDOW_SAMPLES } from "./speech-features";

/** Audio shorter than this (a fifth of a second) is not sent to the model. */
export const MIN_PIECE = SAMPLE_RATE / 5;

/** Where the window that starts at `start` ends: the quietest moment of its
 * last three seconds. Reads only audio[start, start + WINDOW_SAMPLES). */
export function windowCut(audio: Float32Array, start: number): number {
  let cut = start + WINDOW_SAMPLES;
  const step = SAMPLE_RATE / 10;
  let quietest = Infinity;
  for (
    let at = start + WINDOW_SAMPLES - 3 * SAMPLE_RATE;
    at + step <= start + WINDOW_SAMPLES;
    at += step / 2
  ) {
    let energy = 0;
    for (let i = at; i < at + step; i++) energy += audio[i] * audio[i];
    if (energy < quietest) [quietest, cut] = [energy, at + step / 2];
  }
  return cut;
}

/** The pieces a whole recording is transcribed in. */
export function windows(audio: Float32Array): Float32Array[] {
  const out: Float32Array[] = [];
  let start = 0;
  while (audio.length - start > WINDOW_SAMPLES) {
    const cut = windowCut(audio, start);
    out.push(audio.subarray(start, cut));
    start = cut;
  }
  if (audio.length - start > MIN_PIECE) out.push(audio.subarray(start));
  return out;
}

export interface Partial {
  /** Text of the finished windows; it will not change. */
  committed: string;
  /** Text of the audio after them, heard again as more arrives. */
  tail: string;
}

export interface StreamOptions {
  /** Transcribes one piece (at most one window). */
  run(piece: Float32Array): Promise<string>;
  /** Called with the text so far after each update. */
  partial(text: Partial): void;
  /** Least time between the starts of two updates (ms). */
  interval?: number;
  /** Least new audio for another update (samples). */
  minNew?: number;
}

/** Hears audio as it is recorded, and reports the text so far. The model
 * runs one piece at a time: an update starts only after the last ends. */
export class SpeechStream {
  private audio = new Float32Array(SAMPLE_RATE * 10);
  private length = 0;
  /** Samples already in finished windows. */
  private committed = 0;
  private parts: string[] = [];
  /** Audio length at the last update. */
  private heard = 0;
  private lastStart = -Infinity;
  private busy = false;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly interval: number;
  private readonly minNew: number;

  constructor(private readonly options: StreamOptions) {
    this.interval = options.interval ?? 1200;
    this.minNew = options.minNew ?? SAMPLE_RATE * 0.3;
  }

  /** Recorded samples so far. */
  get samples() {
    return this.length;
  }

  push(chunk: Float32Array) {
    if (this.closed || !chunk.length) return;
    if (this.length + chunk.length > this.audio.length) {
      // The old buffer stays as it is: pieces being transcribed read it.
      const grown = new Float32Array(
        Math.max(this.audio.length * 2, this.length + chunk.length),
      );
      grown.set(this.audio.subarray(0, this.length));
      this.audio = grown;
    }
    this.audio.set(chunk, this.length);
    this.length += chunk.length;
    this.kick();
  }

  /** Ends the stream and returns the text of every piece, in order (as the
   * one-shot transcription would), after any update under way. */
  finish(): Promise<string[]> {
    this.stopTimer();
    this.closed = true;
    return this.serial(async () => {
      await this.commit(true);
      if (this.length - this.committed > MIN_PIECE)
        this.parts.push(
          await this.options.run(
            this.audio.subarray(this.committed, this.length),
          ),
        );
      this.committed = this.length;
      return [...this.parts];
    });
  }

  /** Ends the stream without finishing it. */
  cancel() {
    this.stopTimer();
    this.closed = true;
  }

  private stopTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.chain.then(work);
    this.chain = result.catch(() => {});
    return result;
  }

  private kick() {
    if (this.busy || this.closed || this.timer) return;
    if (this.length - this.heard < this.minNew) return;
    // Always from a timer, even with no time to wait: the model blocks the
    // worker while it runs, so the audio that arrived meanwhile is still
    // queued behind this call. Starting at once would hear only the first
    // piece of it, and the text would fall further behind on every update.
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.start();
      },
      Math.max(0, this.lastStart + this.interval - Date.now()),
    );
  }

  private start() {
    if (this.busy || this.closed) return;
    this.busy = true;
    this.lastStart = Date.now();
    this.serial(() => this.update())
      .catch(() => {
        // A failed update is not fatal: the next one, or finish, tries again.
      })
      .finally(() => {
        this.busy = false;
        this.kick();
      });
  }

  /** Transcribes every window that is now final. An update stops when the
   * stream is closed (cancelled, or finishing, which commits the rest
   * itself), so a cancelled stream does not hold up the model. */
  private async commit(finishing = false) {
    while (this.length - this.committed > WINDOW_SAMPLES) {
      if (this.closed && !finishing) return;
      const cut = windowCut(this.audio, this.committed);
      const text = await this.options.run(
        this.audio.subarray(this.committed, cut),
      );
      this.parts.push(text);
      this.committed = cut;
    }
  }

  private async update() {
    await this.commit();
    if (this.closed) return;
    const end = this.length;
    this.heard = end;
    const tail =
      end - this.committed > MIN_PIECE
        ? await this.options.run(this.audio.subarray(this.committed, end))
        : "";
    if (this.closed) return;
    this.options.partial({
      committed: this.parts.filter(Boolean).join(" "),
      tail,
    });
  }
}
