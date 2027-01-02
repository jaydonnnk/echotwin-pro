/** Loads the voice clip, and plays two sounds in step with each other. */

import { SAMPLE_RATE } from "@/acoustics/impulse";
import type { Sounds } from "@/acoustics/impulse-voice";

export type Side = "bare" | "treated";
export const otherSide = (side: Side): Side =>
  side === "bare" ? "treated" : "bare";

export type Voice = { samples: Float32Array; standIn: boolean };

/** The first one that exists is used. Git ignores the stand-in. */
const CLIPS = [
  { url: "/voice/voice.wav", standIn: false },
  { url: "/voice/stand-in.wav", standIn: true },
];

/** The voice clip as one channel at `SAMPLE_RATE`, or `null` if there is none. */
export async function loadVoice(signal: AbortSignal): Promise<Voice | null> {
  for (const { url, standIn } of CLIPS) {
    const response = await fetch(url, { signal });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    const file = await response.arrayBuffer();
    // This kind of context makes no sound, so it needs no tap first.
    const clip = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(file);
    const samples = new Float32Array(clip.length);
    for (let channel = 0; channel < clip.numberOfChannels; channel++) {
      clip.getChannelData(channel).forEach((value, i) => {
        samples[i] += value / clip.numberOfChannels;
      });
    }
    return { samples, standIn };
  }
  return null;
}

/** Long enough to hide the change, and too short to hear as a fade. */
const FADE_SECONDS = 0.03;
/** Gives both sounds time to be ready, so that they start on the same sample. */
const START_SECONDS = 0.05;

/**
 * Plays both rooms at once from the same moment, with only one of them let
 * through. Switching therefore never loses the place, and both go through the
 * same volume control.
 */
export class Player {
  private readonly context = new AudioContext();
  private readonly volume = this.context.createGain();
  private readonly buffers: Record<Side, AudioBuffer>;
  private playing: {
    sources: AudioBufferSourceNode[];
    faders: Record<Side, GainNode>;
    startsAt: number;
  } | null = null;

  /** Call this from a tap. Phones keep the sound off otherwise. */
  constructor(sounds: Sounds) {
    // Without this, the silent switch on an iPhone also mutes web pages.
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "playback";

    this.volume.gain.value = sounds.gain;
    this.volume.connect(this.context.destination);
    const bufferOf = (sound: Float32Array<ArrayBuffer>) => {
      const buffer = this.context.createBuffer(1, sound.length, SAMPLE_RATE);
      buffer.copyToChannel(sound, 0);
      return buffer;
    };
    this.buffers = { bare: bufferOf(sounds.bare), treated: bufferOf(sounds.treated) };
  }

  /** Starts from the beginning. `onEnd` is called only if nothing stops it first. */
  start(side: Side, onEnd: () => void) {
    this.stop();
    // A phone call, or another app, can put the sound on hold at any time. Its
    // clock stops too, so the start time below is right even before it resumes.
    if (this.context.state !== "running") void this.context.resume();

    const startsAt = this.context.currentTime + START_SECONDS;
    const open = (one: Side) => {
      const source = this.context.createBufferSource();
      const fader = this.context.createGain();
      source.buffer = this.buffers[one];
      fader.gain.value = one === side ? 1 : 0;
      source.connect(fader).connect(this.volume);
      source.start(startsAt);
      return { source, fader };
    };
    const bare = open("bare");
    const treated = open("treated");
    const playing = {
      sources: [bare.source, treated.source],
      faders: { bare: bare.fader, treated: treated.fader },
      startsAt,
    };
    this.playing = playing;
    bare.source.onended = () => {
      if (this.playing !== playing) return;
      this.playing = null;
      onEnd();
    };
  }

  switchTo(side: Side) {
    if (!this.playing) return;
    const now = this.context.currentTime;
    for (const one of ["bare", "treated"] as const) {
      const { gain } = this.playing.faders[one];
      const from = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(from, now);
      gain.linearRampToValueAtTime(one === side ? 1 : 0, now + FADE_SECONDS);
    }
  }

  stop() {
    if (!this.playing) return;
    const now = this.context.currentTime;
    for (const { gain } of Object.values(this.playing.faders)) {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(0, now + FADE_SECONDS);
    }
    for (const source of this.playing.sources) source.stop(now + FADE_SECONDS);
    this.playing = null;
  }

  /** Seconds into the sound that is being heard now, or `null` if none is. */
  position() {
    if (!this.playing) return null;
    // Wireless earphones can lag by a quarter of a second. Old browsers do not say.
    const lag = this.context.outputLatency || 0;
    return Math.max(0, this.context.currentTime - lag - this.playing.startsAt);
  }

  close() {
    this.stop();
    void this.context.close();
  }
}
