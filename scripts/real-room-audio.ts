/** Reads phone recordings, using the audio converter that is installed. */
import {
  execFileSync,
  type ExecFileSyncOptionsWithStringEncoding,
} from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export type Recording = {
  file: string;
  sha256: string;
  recordedAt: Date;
  timeSource: "recording" | "file";
  samples: Float32Array;
  sampleRate: number;
};

const QUIET: ExecFileSyncOptionsWithStringEncoding = {
  stdio: ["ignore", "pipe", "pipe"],
  encoding: "utf8",
};

export function isInstalled(program: string, versionFlag: string) {
  try {
    execFileSync(program, [versionFlag], QUIET);
    return true;
  } catch (error) {
    // afconvert has no version flag, so any exit at all shows that it is there.
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

const FLOAT = 3;
const EXTENSIBLE = 0xfffe;

/** Reads a mono 32-bit float WAV file, or returns null for any other kind. */
export function parseWav(bytes: Buffer) {
  if (
    bytes.length < 12 ||
    bytes.toString("latin1", 0, 4) !== "RIFF" ||
    bytes.toString("latin1", 8, 12) !== "WAVE"
  ) {
    return null;
  }
  let sampleRate = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = bytes.toString("latin1", at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt ") {
      const tag = bytes.readUInt16LE(body);
      const format = tag === EXTENSIBLE ? bytes.readUInt16LE(body + 24) : tag;
      const channels = bytes.readUInt16LE(body + 2);
      const bits = bytes.readUInt16LE(body + 14);
      if (format !== FLOAT || channels !== 1 || bits !== 32) return null;
      sampleRate = bytes.readUInt32LE(body + 4);
    } else if (id === "data" && sampleRate > 0) {
      const end = Math.min(bytes.length, body + size);
      const samples = new Float32Array(Math.floor((end - body) / 4));
      for (let i = 0; i < samples.length; i++) {
        samples[i] = bytes.readFloatLE(body + i * 4);
      }
      return { samples, sampleRate };
    }
    at = body + size + (size % 2);
  }
  return null;
}

/** Writes a mono 32-bit float WAV file. */
export function writeWav(
  file: string,
  samples: Float32Array,
  sampleRate: number,
) {
  const bytes = Buffer.alloc(44 + samples.length * 4);
  bytes.write("RIFF", 0, "latin1");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8, "latin1");
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(FLOAT, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 4, 28);
  bytes.writeUInt16LE(4, 32);
  bytes.writeUInt16LE(32, 34);
  bytes.write("data", 36, "latin1");
  bytes.writeUInt32LE(samples.length * 4, 40);
  samples.forEach((sample, i) => bytes.writeFloatLE(sample, 44 + i * 4));
  writeFileSync(file, bytes);
}

/**
 * Converts with ffmpeg, or with the afconvert that every Mac has. The sample rate
 * is kept, and only the first channel is used: mixing a stereo phone recording
 * down would cancel some of the sound.
 */
function convert(file: string, wav: string) {
  const converters: [string, string, string[]][] = [
    [
      "ffmpeg",
      "-version",
      ["-v", "error", "-i", file, "-map", "0:a:0", "-af", "pan=mono|c0=c0", "-c:a", "pcm_f32le", "-y", wav],
    ],
    [
      "afconvert",
      "-h",
      ["-f", "WAVE", "-d", "LEF32", "-c", "1", file, wav],
    ],
  ];
  const installed = converters.filter(([name, flag]) => isInstalled(name, flag));
  if (installed.length === 0) {
    throw new Error("Install ffmpeg to read this kind of recording.");
  }
  const failures: string[] = [];
  for (const [name, , args] of installed) {
    try {
      execFileSync(name, args, QUIET);
      return;
    } catch (error) {
      failures.push(`${name}: ${(error as { stderr?: string }).stderr?.trim()}`);
    }
  }
  throw new Error(`Cannot read ${file}.\n${failures.join("\n")}`);
}

/** When the recording was made, as the phone wrote it inside the file. */
function embeddedTime(file: string) {
  if (!isInstalled("ffprobe", "-version")) return null;
  try {
    const text = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format_tags=creation_time", "-of", "default=nw=1:nk=1", file],
      QUIET,
    ).trim();
    const time = new Date(text);
    // Some recorders write the year 1904, which stands for "not set".
    return time.getFullYear() > 2000 ? time : null;
  } catch {
    return null;
  }
}

export function readRecording(file: string): Recording {
  const bytes = readFileSync(file);
  let audio = parseWav(bytes);
  if (!audio) {
    const folder = mkdtempSync(path.join(tmpdir(), "real-room-"));
    try {
      const wav = path.join(folder, "converted.wav");
      convert(file, wav);
      audio = parseWav(readFileSync(wav));
    } finally {
      rmSync(folder, { recursive: true });
    }
  }
  if (!audio) throw new Error(`Cannot read ${file}.`);
  const embedded = embeddedTime(file);
  const { mtime } = statSync(file);
  return {
    file: path.basename(file),
    sha256: createHash("sha256").update(bytes).digest("hex"),
    recordedAt: embedded ?? mtime,
    timeSource: embedded ? "recording" : "file",
    ...audio,
  };
}

/** Every recording in a folder, whatever the phone calls them. */
export function listRecordings(folder: string) {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
      .map((entry) => path.join(folder, entry.name))
      .sort();
  } catch {
    return [];
  }
}
