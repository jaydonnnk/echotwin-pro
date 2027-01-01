import { MAX_PHOTOS, MAX_TOTAL_BYTES, MIN_PHOTOS } from "@/photo-limits";
import {
  readRoom,
  RoomReadingError,
  type RoomReadingFailure,
} from "@/server/read-room";

export const maxDuration = 60;

const FAILURES: Record<RoomReadingFailure, { status: number; error: string }> = {
  unavailable: {
    status: 503,
    error: "Gemini is not available right now. Try again in a minute.",
  },
  unreadable: {
    status: 502,
    error: "Gemini could not work out this room. Try photos that show whole walls.",
  },
  "not-a-room": {
    status: 422,
    error: "These photos do not look like the inside of a room. Try different ones.",
  },
};

const fail = (status: number, error: string) =>
  Response.json({ error }, { status });

const isJpeg = (bytes: Uint8Array) =>
  bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

export async function POST(request: Request) {
  // Multipart framing adds a little to the photos themselves.
  const declared = Number(request.headers.get("content-length") ?? 0);
  const tooLarge = () =>
    fail(413, "These photos are too large together. Remove one and try again.");
  if (declared > MAX_TOTAL_BYTES + 10_000) return tooLarge();

  let files: File[];
  try {
    const form = await request.formData();
    files = form.getAll("photos").filter((entry) => entry instanceof File);
  } catch {
    return fail(400, "The upload did not arrive in one piece. Try again.");
  }

  if (files.length < MIN_PHOTOS || files.length > MAX_PHOTOS) {
    return fail(400, `Send ${MIN_PHOTOS} to ${MAX_PHOTOS} photos.`);
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) {
    return tooLarge();
  }
  const photos = await Promise.all(
    files.map(async (file) => Buffer.from(await file.arrayBuffer())),
  );
  if (!photos.every(isJpeg)) {
    return fail(400, "Every photo must be a JPEG.");
  }

  try {
    return Response.json(
      await readRoom(photos.map((photo) => photo.toString("base64"))),
    );
  } catch (error) {
    if (!(error instanceof RoomReadingError)) throw error;
    const { status, error: message } = FAILURES[error.reason];
    return fail(status, message);
  }
}
