"use client";

import { useEffect, useRef, useState } from "react";
import { MIN_CLAPS, REFUSAL_MESSAGES } from "@/acoustics/claps";
import type { Room } from "@/room";
import {
  CLAPS,
  TOTAL_SECONDS,
  cueAt,
  encodeWav,
  readFile,
  recordRound,
  type Clip,
  type Cue,
} from "./ClapTool.audio";
import styles from "./ClapTool.module.css";
import type { Reply, Request } from "./ClapTool.worker";

type State =
  | { step: "idle" }
  | { step: "opening" }
  | { step: "recording"; seconds: number; peak: number }
  | { step: "working" }
  | { step: "done"; reply: Reply };

const CUE_TEXT: Record<Cue["kind"], string> = {
  ready: "Step back",
  quiet: "Quiet",
  clap: "Clap once",
  wait: "Wait",
};

/** Runs the analysis in a worker. Stopping `signal` ends it early. */
function analyze(request: Request, signal: AbortSignal) {
  return new Promise<Reply>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./ClapTool.worker.ts", import.meta.url), {
      type: "module",
    });
    signal.addEventListener("abort", () => {
      worker.terminate();
      reject(signal.reason);
    });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      worker.terminate();
      resolve(data);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("The recording could not be measured. Reload the page and try again."));
    };
    worker.postMessage(request);
  });
}

function saveWav(clip: Clip) {
  const url = URL.createObjectURL(new Blob([encodeWav(clip)], { type: "audio/wav" }));
  const link = document.createElement("a");
  link.href = url;
  // The time keeps recordings from before and after treatment apart. Sweden
  // writes dates as 2027-01-09 14:05:00, which is easy to sort.
  const time = new Date().toLocaleString("sv-SE").replace(/\D+/g, "-");
  link.download = `claps-${time}.wav`;
  link.click();
  // Some browsers read the file a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const inSeconds = (value: number) => `${value.toFixed(2)} s`;

export function ClapTool({ room }: { room: Room }) {
  const [state, setState] = useState<State>({ step: "idle" });
  const [problem, setProblem] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<Clip | null>(null);
  const task = useRef<AbortController | null>(null);

  // Lets go of the microphone when the person leaves this screen.
  useEffect(() => () => task.current?.abort(), []);

  async function run(getClip: (signal: AbortSignal) => Promise<Clip>, keep: boolean) {
    task.current?.abort();
    const { signal } = (task.current = new AbortController());
    setProblem(null);
    setRecorded(null);
    try {
      const clip = await getClip(signal);
      signal.throwIfAborted();
      if (keep) setRecorded(clip);
      setState({ step: "working" });
      const reply = await analyze({ clip, room }, signal);
      if (!reply.measured.ok) setProblem(reply.measured.message);
      setState(reply.measured.ok ? { step: "done", reply } : { step: "idle" });
    } catch (error) {
      // Whatever stopped this task has already set the next state.
      if (signal.aborted) return;
      setProblem(error instanceof Error ? error.message : "Something went wrong. Try again.");
      setState({ step: "idle" });
    }
  }

  function record() {
    setState({ step: "opening" });
    void run(
      (signal) =>
        recordRound((seconds, peak) => {
          if (!signal.aborted) setState({ step: "recording", seconds, peak });
        }, signal),
      true,
    );
  }

  function choose(file: File) {
    setState({ step: "working" });
    void run(() => readFile(file), false);
  }

  function cancel() {
    task.current?.abort();
    setState({ step: "idle" });
  }

  const listening = state.step === "opening" || state.step === "recording";

  return (
    <section className={styles.tool} aria-labelledby="clap-title">
      <h3 id="clap-title" className={styles.title}>
        Check the model with claps
      </h3>
      <p className={styles.help}>
        This is for your own room only. Do it while you are in the room you
        described above, because a clap measures the room it is made in. The
        recording stays on your device.
      </p>
      <ol className={styles.steps}>
        <li>Turn off fans and music, and close the doors.</li>
        <li>
          Put the phone or laptop down, and stand at least 4 ft away from it.
        </li>
        <li>
          Clap once, hard, each time the screen says so. There are {CLAPS} claps,
          and it takes {Math.round(TOTAL_SECONDS)} seconds.
        </li>
      </ol>

      {state.step === "recording" && (
        <Recording seconds={state.seconds} peak={state.peak} />
      )}

      <div className={styles.actions}>
        <button
          type="button"
          className={listening ? styles.secondary : styles.primary}
          disabled={state.step === "working"}
          onClick={listening ? cancel : record}
        >
          {listening ? "Cancel" : recorded ? "Record again" : "Record claps"}
        </button>
        {!listening && (
          <label
            className={styles.secondary}
            data-disabled={state.step === "working" || undefined}
          >
            Choose a recording
            <input
              type="file"
              accept="audio/*"
              className={styles.fileInput}
              disabled={state.step === "working"}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) choose(file);
              }}
            />
          </label>
        )}
        {recorded && !listening && (
          <button
            type="button"
            className={styles.link}
            onClick={() => saveWav(recorded)}
          >
            Save this recording
          </button>
        )}
      </div>

      {/* Silent while recording, so a screen reader does not talk over the claps. */}
      <p className={styles.status} role="status">
        {state.step === "opening"
          ? "Waiting for the microphone."
          : state.step === "working"
            ? "Measuring the claps."
            : ""}
      </p>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      {state.step === "done" && <Results reply={state.reply} />}
    </section>
  );
}

/** Brings a part that just appeared onto the screen. */
function useScrollIntoView(block: ScrollLogicalPosition) {
  const ref = useRef<HTMLDivElement>(null);
  // The braces matter: newer browsers return a promise, which React rejects.
  useEffect(() => {
    void ref.current?.scrollIntoView({ block });
  }, [block]);
  return ref;
}

function Recording({ seconds, peak }: { seconds: number; peak: number }) {
  const ref = useScrollIntoView("center");
  const cue = cueAt(seconds);
  // From -60 dB, which is near silence, up to the loudest the microphone takes.
  const loudness = Math.max(0, Math.min(1, 1 + Math.log10(Math.max(peak, 1e-9)) / 3));
  return (
    <div ref={ref} className={styles.cue} data-kind={cue.kind}>
      <p className={styles.cueText}>{CUE_TEXT[cue.kind]}</p>
      <p className={styles.cueCount}>
        {cue.kind === "ready"
          ? `Starting in ${cue.secondsLeft}`
          : cue.kind === "quiet"
            ? `${CLAPS} claps to go`
            : `Clap ${cue.number} of ${CLAPS}`}
      </p>
      <div className={styles.meter} aria-hidden="true">
        <div style={{ transform: `scaleX(${loudness})` }} />
      </div>
    </div>
  );
}

/** A gap this large, in percent, usually means the wrong size or materials. */
const LARGE_GAP = 25;

/** How the two numbers compare, in words. */
export function compare(measured: number, modeled: number) {
  const percent = Math.round((measured / modeled - 1) * 100);
  const gap =
    percent === 0
      ? "The measured time matches the modeled one."
      : `The measured time is ${Math.abs(percent)}% ${percent > 0 ? "longer" : "shorter"} than the modeled one.`;
  return Math.abs(percent) > LARGE_GAP
    ? `${gap} That is a large gap, so check the size and materials you confirmed.`
    : `${gap} Some gap is normal, because furniture, people, and real materials differ from the model.`;
}

function Results({ reply: { measured, modeled } }: { reply: Reply }) {
  const ref = useScrollIntoView("nearest");
  if (!measured.ok) return null;
  const { reverbTime, spread, bands } = measured;
  const refused = bands.flatMap((band) => (band.seconds === null ? [band] : []));
  const reasons = [...new Set(refused.map((band) => band.refusal))];
  return (
    <div ref={ref} className={styles.results}>
      <h4 className={styles.subtitle}>Reverb time</h4>
      {reverbTime !== null && spread !== null ? (
        <>
          <dl className={styles.headline}>
            <div>
              <dt>Measured</dt>
              <dd>{inSeconds(reverbTime)}</dd>
              <dd className={styles.note}>
                From your claps, which differ by about {inSeconds(spread)}
              </dd>
            </div>
            <div>
              <dt>Modeled</dt>
              <dd>{inSeconds(modeled.reverbTime)}</dd>
              <dd className={styles.note}>
                From the size and materials you confirmed
              </dd>
            </div>
          </dl>
          <p className={styles.help}>
            {compare(reverbTime, modeled.reverbTime)}
          </p>
        </>
      ) : (
        <p className={styles.help}>
          There is no overall number, because it needs 500, 1000, and 2000 Hz.
          You can still compare the pitches that could be measured.
        </p>
      )}
      <table className={styles.bands}>
        <thead>
          <tr>
            <th scope="col">Pitch</th>
            <th scope="col">Measured</th>
            <th scope="col">Modeled</th>
          </tr>
        </thead>
        <tbody>
          {bands.map((band, i) => (
            <tr key={band.hz}>
              <th scope="row">{band.hz} Hz</th>
              <td>{band.seconds === null ? "Unclear" : inSeconds(band.seconds)}</td>
              <td>{inSeconds(modeled.reverbTimes[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {reasons.map((reason) => (
        <p key={reason} className={styles.help}>
          <strong>
            {refused
              .filter((band) => band.refusal === reason)
              .map((band) => `${band.hz} Hz`)
              .join(", ")}
            :
          </strong>{" "}
          {REFUSAL_MESSAGES[reason]}
        </p>
      ))}
      <p className={styles.help}>
        {measured.clapsHeard} claps heard. Each number averages at least{" "}
        {MIN_CLAPS} of them.
      </p>
    </div>
  );
}
