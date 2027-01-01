/** Does the heavy work away from the page, so the page never freezes. */

import { analyzeClaps, type ClapReading } from "@/acoustics/claps";
import { simulate, type SimResult } from "@/acoustics/simulate";
import type { Room } from "@/room";
import type { Clip } from "./ClapTool.audio";

export type Request = { clip: Clip; room: Room };
export type Reply = { measured: ClapReading; modeled: SimResult };

addEventListener("message", ({ data }: MessageEvent<Request>) => {
  const reply: Reply = {
    measured: analyzeClaps(data.clip.samples, data.clip.sampleRate),
    modeled: simulate(data.room),
  };
  postMessage(reply);
});
