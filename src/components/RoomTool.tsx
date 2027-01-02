"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_PHOTOS, MAX_TOTAL_BYTES, MIN_PHOTOS } from "@/photo-limits";
import type { Room, RoomDraft, Surface } from "@/room";
import { SAMPLE_CLASSROOM } from "@/sample-rooms";
import { ConfirmedRoom } from "./ConfirmedRoom";
import { shrinkPhoto } from "./photos";
import { BLANK_ROOM, formFromRoom, type RoomForm } from "./room-form";
import { RoomEditor } from "./RoomEditor";
import styles from "./RoomTool.module.css";

type Photo = { id: number; file: File; url: string };
type Step = "photos" | "edit" | "confirmed";

const messageFrom = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

async function requestReading(photos: Photo[]): Promise<RoomDraft> {
  const body = new FormData();
  photos.forEach((photo) => body.append("photos", photo.file));
  let response: Response;
  try {
    response = await fetch("/api/room", { method: "POST", body });
  } catch {
    throw new Error("The photos did not upload. Check your connection and try again.");
  }
  // The firewall's per-visitor limit answers in plain text, before our route runs.
  if (response.status === 429) {
    throw new Error(
      "You have used all your tries for now. Wait 10 minutes, then try again.",
    );
  }
  const reply: unknown = await response.json().catch(() => null);
  if (response.ok && reply) return reply as RoomDraft;
  const error = (reply as { error?: unknown } | null)?.error;
  throw new Error(
    typeof error === "string"
      ? error
      : "Reading the room took too long or failed. Try again.",
  );
}

export function RoomTool() {
  const [step, setStep] = useState<Step>("photos");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<"adding" | "reading" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [form, setForm] = useState<RoomForm | null>(null);
  const [sizeBasis, setSizeBasis] = useState<string | null>(null);
  const [unseen, setUnseen] = useState<Surface[]>([]);
  const [room, setRoom] = useState<Room | null>(null);
  /** Set while the sample classroom is open, and whether to play its recorded run. */
  const [sample, setSample] = useState<{ replay: boolean } | null>(null);

  const nextId = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  // Each step replaces the last, so move focus to the new heading.
  useEffect(() => {
    if (firstRender.current) firstRender.current = false;
    else heading.current?.focus();
  }, [step, sample]);

  async function addPhotos(files: File[]) {
    setProblem(null);
    setBusy("adding");
    const space = MAX_PHOTOS - photos.length;
    const results = await Promise.allSettled(files.slice(0, space).map(shrinkPhoto));
    const added = results.flatMap((result) =>
      result.status === "fulfilled"
        ? [{
            id: nextId.current++,
            file: result.value,
            url: URL.createObjectURL(result.value),
          }]
        : [],
    );
    setPhotos((current) => [...current, ...added]);
    const failed = results.find((result) => result.status === "rejected");
    if (failed) setProblem(messageFrom(failed.reason));
    else if (files.length > space) {
      setProblem(`Only the first ${MAX_PHOTOS} photos were kept.`);
    }
    setBusy(null);
  }

  function removePhoto(photo: Photo) {
    URL.revokeObjectURL(photo.url);
    setPhotos((current) => current.filter(({ id }) => id !== photo.id));
    setProblem(null);
  }

  async function read() {
    setProblem(null);
    setBusy("reading");
    try {
      const draft = await requestReading(photos);
      setForm(formFromRoom(draft.room));
      setSizeBasis(draft.sizeBasis);
      setUnseen(draft.unseen);
      setStep("edit");
    } catch (error) {
      setProblem(messageFrom(error));
    } finally {
      setBusy(null);
    }
  }

  function enterByHand() {
    setForm(formFromRoom(BLANK_ROOM));
    setSizeBasis(null);
    setUnseen([]);
    setProblem(null);
    setStep("edit");
  }

  function openSample(replay: boolean) {
    setProblem(null);
    setSample({ replay });
    setStep("confirmed");
  }

  const missing = MIN_PHOTOS - photos.length;
  const tooLarge =
    photos.reduce((sum, { file }) => sum + file.size, 0) > MAX_TOTAL_BYTES;

  const confirmed = sample ? SAMPLE_CLASSROOM : room;
  if (step === "confirmed" && confirmed) {
    return (
      <section className={styles.tool}>
        <h2 ref={heading} tabIndex={-1} className={styles.title}>
          {sample ? "Sample classroom" : "Your room is confirmed"}
        </h2>
        {sample && (
          <p className={styles.help}>
            This is a modeled example, not a real room. It is 30 x 28 ft, with
            painted block walls, a hard ceiling, and a vinyl floor.
          </p>
        )}
        <ConfirmedRoom
          key={sample ? `sample-${sample.replay}` : "own"}
          room={confirmed}
          isSample={sample !== null}
          replayAtOnce={sample?.replay ?? false}
          onReplay={() => openSample(true)}
        />
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            setSample(null);
            setStep(sample && !room ? "photos" : sample ? "confirmed" : "edit");
          }}
        >
          {sample
            ? room
              ? "Back to my room"
              : "Use my own room"
            : "Change the room"}
        </button>
      </section>
    );
  }

  if (step === "edit" && form) {
    return (
      <section className={styles.tool}>
        <h2 ref={heading} tabIndex={-1} className={styles.title}>
          {sizeBasis === null ? "Enter your room" : "Check what Gemini saw"}
        </h2>
        <p className={styles.help}>
          {sizeBasis === null
            ? "These are example numbers. Replace them with your own."
            : `These are estimates from your photos, so correct anything that is off. Gemini judged the size from ${sizeBasis.trim().replace(/\.$/, "")}.`}
        </p>
        {sizeBasis !== null && (
          <ol className={styles.photos}>
            {photos.map((photo, i) => (
              <li key={photo.id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob */}
                <img src={photo.url} alt={`Your photo ${i + 1}`} />
                <span>{i === 0 ? "Photo 1, front wall" : `Photo ${i + 1}`}</span>
              </li>
            ))}
          </ol>
        )}
        <RoomEditor
          form={form}
          unseen={unseen}
          onChange={setForm}
          onConfirm={(confirmed) => {
            setRoom(confirmed);
            setStep("confirmed");
          }}
          onBack={() => setStep("photos")}
        />
      </section>
    );
  }

  return (
    <section className={styles.tool} aria-busy={busy !== null}>
      <h2 ref={heading} tabIndex={-1} className={styles.title}>
        Show us your room
      </h2>
      <p className={styles.help}>
        Turn the lights on and add {MIN_PHOTOS} to {MAX_PHOTOS} photos that show
        every wall, the floor, and the ceiling. Start with the front wall, then
        turn right for each photo. Keep people out of them, including in
        mirrors. Google&apos;s Gemini reads the photos, and we do not keep them.
      </p>

      {photos.length > 0 && (
        <ol className={styles.photos}>
          {photos.map((photo, i) => (
            <li key={photo.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob */}
              <img src={photo.url} alt={`Your photo ${i + 1}`} />
              <span>{i === 0 ? "Photo 1, front wall" : `Photo ${i + 1}`}</span>
              <button
                type="button"
                className={styles.link}
                disabled={busy !== null}
                onClick={() => removePhoto(photo)}
                aria-label={`Remove photo ${i + 1}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}

      <div className={styles.actions}>
        {photos.length < MAX_PHOTOS && (
          <label
            className={missing > 0 ? styles.primary : styles.secondary}
            data-disabled={busy !== null || undefined}
          >
            {busy === "adding"
              ? "Adding photos"
              : photos.length === 0
                ? "Add photos"
                : "Add more photos"}
            <input
              type="file"
              accept="image/*"
              multiple
              className={styles.fileInput}
              disabled={busy !== null}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length > 0) void addPhotos(files);
              }}
            />
          </label>
        )}
        {missing <= 0 && (
          <button
            type="button"
            className={styles.primary}
            disabled={busy !== null || tooLarge}
            onClick={read}
          >
            {busy === "reading" ? "Reading your room" : "Read my room"}
          </button>
        )}
        <button
          type="button"
          className={styles.link}
          disabled={busy !== null}
          onClick={enterByHand}
        >
          Enter the room myself
        </button>
        <button
          type="button"
          className={styles.link}
          disabled={busy !== null}
          onClick={() => openSample(false)}
        >
          Try a sample classroom
        </button>
      </div>

      <p className={styles.status} role="status">
        {busy === "reading"
          ? "Gemini is looking at your photos. This can take up to a minute."
          : photos.length > 0 && missing > 0
            ? `Add ${missing} more ${missing === 1 ? "photo" : "photos"}.`
            : ""}
      </p>
      {(problem || tooLarge) && (
        <p className={styles.problem} role="alert">
          {problem ?? "These photos are too large together. Remove one."}
        </p>
      )}
    </section>
  );
}
