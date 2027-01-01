import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    interactions = { create };
  },
}));

import { RESPONSE_SCHEMA } from "@/server/read-room";
import { POST } from "./route";

const reading = {
  isRoom: true,
  sizeBasis: "the door (6.7 ft tall)",
  unseen: ["back"],
  room: {
    width: 6,
    length: 8,
    height: 2.7,
    surfaces: {
      front: "drywall",
      right: "drywall",
      back: "drywall",
      left: "glass",
      floor: "vinyl",
      ceiling: "acoustic-tile",
    },
    // Runs 1 m past the end of the 6 m front wall.
    openings: [
      { kind: "whiteboard", wall: "front", left: 4, bottom: 0.9, width: 3, height: 1.2 },
    ],
  },
};
const reply = (value: unknown) => ({
  output_text: typeof value === "string" ? value : JSON.stringify(value),
});

const jpeg = (bytes = 100) => {
  const data = new Uint8Array(bytes);
  data.set([0xff, 0xd8, 0xff]);
  return new File([data], "photo.jpg", { type: "image/jpeg" });
};
const send = (photos: File[]) => {
  const body = new FormData();
  photos.forEach((photo) => body.append("photos", photo));
  return POST(new Request("http://localhost/api/room", { method: "POST", body }));
};
const three = () => [jpeg(), jpeg(), jpeg()];

beforeEach(() => {
  create.mockReset();
  vi.stubEnv("GEMINI_API_KEY", "test");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/room", () => {
  it("returns a draft, with openings trimmed to their wall", async () => {
    create.mockResolvedValue(reply(reading));
    const response = await send(three());
    expect(response.status).toBe(200);
    const draft = await response.json();
    expect(draft.sizeBasis).toBe(reading.sizeBasis);
    expect(draft.unseen).toEqual(["back"]);
    expect(draft.room.openings[0]).toMatchObject({ left: 4, width: 2 });
  });

  it("sends Gemini a format without limits, which it refuses as too complex", () => {
    expect(JSON.stringify(RESPONSE_SCHEMA)).not.toMatch(
      /minimum|maximum|minItems|maxItems|minLength|maxLength|pattern/i,
    );
  });

  it("asks Gemini not to store the photos, and not to retry", async () => {
    create.mockResolvedValue(reply(reading));
    await send(three());
    const [body, options] = create.mock.calls[0]!;
    expect(body).toMatchObject({ model: "gemini-helium", store: false });
    expect(options).toMatchObject({ maxRetries: 0 });
  });

  it.each([429, 503, undefined])(
    "falls back to the second model after status %s",
    async (status) => {
      create
        .mockRejectedValueOnce(Object.assign(new Error("busy"), { status }))
        .mockResolvedValueOnce(reply(reading));
      expect((await send(three())).status).toBe(200);
      expect(create.mock.calls.map(([body]) => body.model)).toEqual([
        "gemini-helium",
        "gemini-3.8-flash",
      ]);
    },
  );

  it("gives up with a clear message when both models fail", async () => {
    create.mockRejectedValue(Object.assign(new Error("busy"), { status: 503 }));
    const response = await send(three());
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/not available/);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("does not start a second try without enough time to finish it", async () => {
    vi.useFakeTimers();
    try {
      create.mockImplementation(async () => {
        vi.advanceTimersByTime(50_000);
        throw new Error("Request timed out");
      });
      expect((await send(three())).status).toBe(503);
      expect(create).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not try again when the key is refused", async () => {
    create.mockRejectedValue(Object.assign(new Error("no"), { status: 403 }));
    expect((await send(three())).status).toBe(503);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["text that is not JSON", "The room is nice."],
    ["an empty reply", ""],
    ["an unknown unseen surface", { ...reading, unseen: ["roof"] }],
    ["an unknown material", { ...reading, room: { ...reading.room, surfaces: { ...reading.room.surfaces, floor: "lava" } } }],
    ["an impossible size", { ...reading, room: { ...reading.room, height: 400 } }],
  ])("reports %s without crashing", async (_name, value) => {
    create.mockResolvedValue(reply(value));
    const response = await send(three());
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/could not work out/);
  });

  it("says so when the photos are not of a room", async () => {
    create.mockResolvedValue(reply({ ...reading, isRoom: false }));
    expect((await send(three())).status).toBe(422);
  });

  it.each([
    ["too few photos", [jpeg(), jpeg()], 400],
    ["too many photos", Array.from({ length: 7 }, () => jpeg()), 400],
    ["a file that is not a JPEG", [jpeg(), jpeg(), new File(["hello"], "a.jpg")], 400],
    ["more than 4 MB", [jpeg(2e6), jpeg(2e6), jpeg(2e6)], 413],
  ])("rejects %s before calling Gemini", async (_name, photos, status) => {
    expect((await send(photos)).status).toBe(status);
    expect(create).not.toHaveBeenCalled();
  });
});
