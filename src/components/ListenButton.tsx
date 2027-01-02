"use client";

import { useEffect, useRef, useState } from "react";
import type { Panel } from "@/acoustics/simulate";
import { TARGET_SECONDS } from "@/layout";
import type { Room } from "@/room";
import { LevelChart } from "./ListenButton.chart";
import styles from "./ListenButton.module.css";
import { loadVoice, otherSide, Player, type Side } from "./ListenButton.player";
import type { ListenReply, ListenRequest } from "./ListenButton.worker";

/** What the bare room is compared with. */
export type TreatedRoom = {
  /** Names the button, such as "With the plan". */
  name: string;
  /** One plain sentence on what was added to the room. */
  description: string;
  panels: readonly Panel[];
};

type Result = ListenReply & { standIn: boolean };

/** Loads the voice and compares the rooms, without holding up the page. */
async function prepare(
  room: Room,
  treatment: TreatedRoom,
  signal: AbortSignal,
): Promise<Result> {
  const voice = await loadVoice(signal);
  signal.throwIfAborted();
  const worker = new Worker(new URL("./ListenButton.worker.ts", import.meta.url));
  try {
    const reply = await new Promise<ListenReply>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<ListenReply>) => resolve(data);
      worker.onerror = () => reject(new Error("The sound worker failed."));
      signal.addEventListener("abort", () => reject(signal.reason));
      const request: ListenRequest = {
        room,
        panels: treatment.panels,
        voice: voice?.samples ?? null,
      };
      worker.postMessage(request);
    });
    return { ...reply, standIn: voice?.standIn ?? false };
  } finally {
    worker.terminate();
  }
}

/**
 * Plays the same voice in the bare room and in the treated room. Keep
 * `treatment` the same object between renders, because a new one starts the work
 * again.
 */
export function ListenButton({
  room,
  treatment,
}: {
  room: Room;
  treatment: TreatedRoom;
}) {
  const [answer, setAnswer] = useState<{
    for: TreatedRoom;
    result: Result | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [side, setSide] = useState<Side>("bare");
  const [playing, setPlaying] = useState<Player | null>(null);
  const player = useRef<Player | null>(null);
  /** After the first room, play the other one, unless the user takes over. */
  const playBoth = useRef(false);

  useEffect(() => {
    const stop = new AbortController();
    prepare(room, treatment, stop.signal)
      .catch((error: unknown) => {
        if (!stop.signal.aborted) console.error(error);
        return null;
      })
      .then((result) => {
        if (!stop.signal.aborted) setAnswer({ for: treatment, result });
      });
    return () => {
      stop.abort();
      player.current?.close();
      player.current = null;
      setPlaying(null);
    };
  }, [room, treatment, attempt]);

  const current = answer?.for === treatment ? answer : null;
  const result = current?.result;
  const sounds = result?.sounds;

  function play(from: Side) {
    if (!sounds) return;
    const now = (player.current ??= new Player(sounds));
    setSide(from);
    setPlaying(now);
    now.start(from, () => {
      if (playBoth.current) {
        playBoth.current = false;
        play(otherSide(from));
      } else {
        setPlaying(null);
        // Ready to hear before, then after, once more.
        setSide("bare");
      }
    });
  }

  function choose(next: Side) {
    setSide(next);
    playBoth.current = false;
    if (playing) playing.switchTo(next);
  }

  function toggle() {
    if (playing) {
      playing.stop();
      setPlaying(null);
    } else {
      playBoth.current = true;
      play(side);
    }
  }

  const names: Record<Side, string> = {
    bare: "Bare room",
    treated: treatment.name,
  };

  return (
    <section className={styles.listen} aria-busy={!current}>
      <h3 className={styles.title}>Hear the difference</h3>
      <p className={styles.text}>
        The same voice at the same volume setting, before and after treatment.{" "}
        {treatment.description}
      </p>

      <div className={styles.rooms} role="group" aria-label="Room to listen in">
        {(["bare", "treated"] as const).map((one) => (
          <button
            key={one}
            type="button"
            className={styles.room}
            data-side={one}
            aria-pressed={side === one}
            disabled={!sounds}
            onClick={() => choose(one)}
          >
            <span className={styles.name}>{names[one]}</span>
            <span className={styles.time}>
              {result ? `${result.reverbTimes[one].toFixed(2)} s` : "..."}
            </span>
            <span>Modeled reverb</span>
          </button>
        ))}
      </div>
      <p className={styles.target}>
        Modeled reverb vs {TARGET_SECONDS} s target. Lower is clearer for speech.
      </p>

      {!current && (
        <p className={styles.text} role="status">
          Working out how your room sounds.
        </p>
      )}
      {current && !result && (
        <div className={styles.problem} role="alert">
          <p>The sound could not be made.</p>
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              setAnswer(null);
              setAttempt((count) => count + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}
      {result && !sounds && (
        <p className={styles.missing} role="status">
          There is no voice clip yet, so there is nothing to play. The modeled
          reverb times above do not need it.
        </p>
      )}

      {sounds && (
        <>
          <div className={styles.actions}>
            <button type="button" className={styles.play} onClick={toggle}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d={playing ? "M2 2h12v12H2z" : "M3 1l12 7-12 7z"} />
              </svg>
              {playing ? "Stop" : "Listen"}
            </button>
            <p role="status">
              {playing
                ? `Playing: ${names[side]}`
                : "Plays both rooms, one after the other. Tap a room to switch."}
            </p>
          </div>
          <h4 className={styles.chartTitle}>Loudness over time</h4>
          <LevelChart levels={sounds.levels} side={side} player={playing} />
          <p className={styles.note}>
            Echo fills the gaps between words. Both sounds are modeled from the
            room&apos;s size and materials, not recorded there. The model covers
            350 to 5,700 Hz, and lower and higher sounds follow the nearest
            values.
          </p>
          {result.standIn && (
            <p className={styles.missing}>
              This is a computer voice for testing. A real recording will
              replace it.
            </p>
          )}
        </>
      )}
    </section>
  );
}
