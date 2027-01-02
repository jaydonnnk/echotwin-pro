import * as z from "zod";
import type { Readings } from "./predict";

/** `bare.json` and `treated.json`: what the clap recordings said. Numbers only. */

const reading = z.number().positive().nullable();
const readings = z.tuple([reading, reading, reading, reading]);

const recordingSchema = z.object({
  /**
   * A plain number, such as "bare 1". The phone's own file name is never saved,
   * because Voice Memos can name a recording after the place it was made in.
   */
  name: z.string(),
  /** Fingerprint of the recording, which itself stays out of Git. */
  sha256: z.string(),
  recordedAt: z.iso.datetime(),
  /** "recording" is the time inside the file, "file" is its date on this disk. */
  timeSource: z.enum(["recording", "file"]),
  /** Seconds for the sound to fade by 60 dB, in the order of `BANDS`. */
  reverbTimes: readings,
  /** Standard deviation between claps, in seconds. */
  spread: z.tuple([
    z.number().nullable(),
    z.number().nullable(),
    z.number().nullable(),
    z.number().nullable(),
  ]),
  claps: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  /** Why a band, or the whole recording, gave no number. */
  refusals: z.array(z.string()),
});

export type RecordingResult = z.infer<typeof recordingSchema>;

export const measurementSchema = z.object({
  label: z.string(),
  madeUp: z.boolean(),
  phase: z.enum(["bare", "treated"]),
  measuredAt: z.iso.datetime(),
  /** The average over the recordings, each weighted by its number of claps. */
  reverbTimes: readings,
  recordings: z.array(recordingSchema).min(1),
});

export type Measurement = z.infer<typeof measurementSchema>;

/** Averages several recordings of one room, band by band. */
export function combine(recordings: readonly RecordingResult[]): Readings {
  return [0, 1, 2, 3].map((band) => {
    let claps = 0;
    let sum = 0;
    for (const recording of recordings) {
      const time = recording.reverbTimes[band];
      if (time === null) continue;
      claps += recording.claps[band];
      sum += time * recording.claps[band];
    }
    return claps > 0 ? sum / claps : null;
  }) as Readings;
}
