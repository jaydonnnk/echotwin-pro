/** Gets clap recordings from the microphone or a file, as plain samples. */

/** One channel of sound, from -1 to 1. */
export type Clip = { samples: Float32Array; sampleRate: number };

/** Time to walk away from the phone. This part is not kept. */
const READY_SECONDS = 5;
/** Quiet before the first clap, so the background noise can be heard. */
const QUIET_SECONDS = 1;
/** Two more than the four that are needed. */
export const CLAPS = 6;
const CLAP_EVERY_SECONDS = 3.5;
const SHOW_CLAP_SECONDS = 1;
export const TOTAL_SECONDS =
  READY_SECONDS + QUIET_SECONDS + CLAPS * CLAP_EVERY_SECONDS;

export type Cue =
  | { kind: "ready"; secondsLeft: number }
  | { kind: "quiet" }
  | { kind: "clap"; number: number }
  | { kind: "wait"; number: number };

/** What the person should be doing at this moment of the recording. */
export function cueAt(seconds: number): Cue {
  if (seconds < READY_SECONDS) {
    return { kind: "ready", secondsLeft: Math.ceil(READY_SECONDS - seconds) };
  }
  const clapping = seconds - READY_SECONDS - QUIET_SECONDS;
  if (clapping < 0) return { kind: "quiet" };
  const number = Math.min(CLAPS, Math.floor(clapping / CLAP_EVERY_SECONDS) + 1);
  const kind = clapping % CLAP_EVERY_SECONDS < SHOW_CLAP_SECONDS ? "clap" : "wait";
  return { kind, number };
}

/** Voice processing, which would change how the claps fade. */
const PROCESSING = ["echoCancellation", "noiseSuppression", "autoGainControl"] as const;

/**
 * Sends the raw samples out in batches of 2048. Its outputs stay silent.
 * It is loaded from a string because a worklet needs a script address of its own.
 */
const WORKLET = `registerProcessor("clap-recorder", class extends AudioWorkletProcessor {
  batch = new Float32Array(2048);
  filled = 0;
  process([input]) {
    if (!input[0]) return true;
    this.batch.set(input[0], this.filled);
    this.filled += input[0].length;
    if (this.filled === this.batch.length) {
      this.port.postMessage(this.batch);
      this.filled = 0;
    }
    return true;
  }
});`;

/** A microphone error in words that say what to do next. */
export function microphoneProblem(error: unknown) {
  switch (error instanceof Error ? error.name : "") {
    case "NotAllowedError":
    case "SecurityError":
      return "The microphone is blocked. Allow it for this site in your browser settings and try again, or choose a recording instead.";
    case "NotFoundError":
      return "No microphone was found. Connect one and try again, or choose a recording instead.";
    case "NotReadableError":
    case "AbortError":
      return "The microphone could not start. Close other apps that use it and try again.";
    default:
      return "Recording did not work in this browser. Record with another app, then choose that file here.";
  }
}

/** Opens the microphone with all voice processing off, or says why it cannot. */
async function openMicrophone() {
  // Browsers hide the microphone from pages that are not on HTTPS or localhost.
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      "This page cannot use the microphone. Open it at an address that starts with https, or choose a recording instead.",
    );
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 1 },
      },
    });
  } catch (error) {
    throw new Error(microphoneProblem(error));
  }
  const settings = stream.getAudioTracks()[0].getSettings();
  if (PROCESSING.some((name) => settings[name] === true)) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error(
      "This browser changes the sound to make voices clearer, which spoils the measurement. Record with another app, then choose that file here.",
    );
  }
  return stream;
}

/** Joins the batches, without the time taken to walk away from the phone. */
function joinBatches(batches: Float32Array[], sampleRate: number): Clip {
  const all = new Float32Array(batches.reduce((sum, b) => sum + b.length, 0));
  let at = 0;
  for (const batch of batches) {
    all.set(batch, at);
    at += batch.length;
  }
  return { samples: all.slice(Math.round(READY_SECONDS * sampleRate)), sampleRate };
}

const peakOf = (samples: Float32Array) =>
  samples.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0);

/**
 * Records one full round of claps, and stops by itself, because the person is
 * away from the screen. `onProgress` gets the time so far and the loudness.
 */
export async function recordRound(
  onProgress: (seconds: number, peak: number) => void,
  signal: AbortSignal,
): Promise<Clip> {
  const stream = await openMicrophone();
  let context: AudioContext | null = null;
  const script = URL.createObjectURL(
    new Blob([WORKLET], { type: "text/javascript" }),
  );
  try {
    signal.throwIfAborted();
    const audio = (context = new AudioContext());
    await audio.audioWorklet.addModule(script);
    // Not awaited: a browser may hold this back, and Cancel must still work.
    void audio.resume();
    const recorder = new AudioWorkletNode(audio, "clap-recorder", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    const batches: Float32Array[] = [];
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      signal.addEventListener("abort", () => reject(signal.reason));
      stream.getAudioTracks()[0].addEventListener("ended", () =>
        reject(new Error("The microphone stopped early. Check it and try again.")),
      );
      recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        batches.push(data);
        const seconds = (batches.length * data.length) / audio.sampleRate;
        onProgress(seconds, peakOf(data));
        if (seconds >= TOTAL_SECONDS) resolve();
      };
      audio.createMediaStreamSource(stream).connect(recorder);
      // Some browsers only run nodes that lead to the speakers.
      recorder.connect(audio.destination);
    });
    const clip = joinBatches(batches, audio.sampleRate);
    if (peakOf(clip.samples) === 0) {
      throw new Error("The microphone sent no sound. Check that it is not muted, then try again.");
    }
    return clip;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    void context?.close();
    URL.revokeObjectURL(script);
  }
}

const MAX_FILE_BYTES = 20_000_000;
const MAX_FILE_SECONDS = 180;

/** Opens a sound file, and keeps its loudest channel. */
export async function readFile(file: File): Promise<Clip> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${file.name} is over 20 MB. Choose a shorter recording.`);
  }
  let buffer: AudioBuffer;
  try {
    buffer = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error(
      `This browser cannot open ${file.name}. Choose a sound file, such as WAV, M4A, or MP3.`,
    );
  }
  if (buffer.duration > MAX_FILE_SECONDS) {
    throw new Error(`${file.name} is over 3 minutes long. Choose a shorter recording.`);
  }
  // Mixing channels could make them cancel each other out.
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  );
  const samples = channels.reduce((best, channel) =>
    peakOf(channel) > peakOf(best) ? channel : best,
  );
  return { samples: samples.slice(), sampleRate: buffer.sampleRate };
}

/** A 16-bit WAV file, so a recording can be kept and measured again. */
export function encodeWav({ samples, sampleRate }: Clip) {
  const HEADER = 44;
  const view = new DataView(new ArrayBuffer(HEADER + samples.length * 2));
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, HEADER - 8 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); // size of the format part
  view.setUint16(20, 1, true); // plain samples, not compressed
  view.setUint16(22, 1, true); // channels
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => {
    const limited = Math.max(-1, Math.min(1, v));
    view.setInt16(HEADER + i * 2, Math.round(limited * 32767), true);
  });
  return view.buffer;
}
