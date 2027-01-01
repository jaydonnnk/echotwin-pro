/** Does the slow sums away from the page, so that the page never freezes. */

import { compareRooms, type Comparison } from "@/acoustics/impulse-voice";
import type { Panel } from "@/acoustics/simulate";
import type { Room } from "@/room";

export type ListenRequest = {
  room: Room;
  panels: readonly Panel[];
  voice: Float32Array | null;
};
export type ListenReply = Comparison;

// TypeScript thinks this file runs in a page, where `postMessage` is different.
const worker = self as unknown as {
  onmessage: (event: MessageEvent<ListenRequest>) => void;
  postMessage: (reply: ListenReply, moved: Transferable[]) => void;
};

worker.onmessage = ({ data: { room, panels, voice } }) => {
  const reply = compareRooms(room, panels, voice);
  const moved = reply.sounds
    ? [reply.sounds.bare.buffer, reply.sounds.treated.buffer]
    : [];
  worker.postMessage(reply, moved);
};
