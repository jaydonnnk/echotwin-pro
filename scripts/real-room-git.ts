/** What Git knows about a file: when it was committed, and whether it changed. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Evidence } from "@/real-room/verdict";

function git(folder: string, ...args: string[]) {
  return execFileSync("git", ["-C", folder, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

const lines = (text: string) => (text === "" ? [] : text.split("\n"));

/** Commits that touched a file, newest first. Times are in milliseconds. */
export function commitsOf(file: string) {
  let log: string;
  try {
    log = git(
      path.dirname(file),
      "log",
      "--format=%H %ct",
      "--",
      path.basename(file),
    );
  } catch {
    // Not in a repository, or a repository with no commits yet.
    return [];
  }
  return lines(log).map((line) => {
    const [hash, seconds] = line.split(" ");
    return { hash, time: Number(seconds) * 1000 };
  });
}

/** True if the file is in the latest commit, and the one on disk is the same. */
export function isCommitted(file: string) {
  const folder = path.dirname(file);
  const name = path.basename(file);
  try {
    git(folder, "cat-file", "-e", `HEAD:./${name}`);
    return git(folder, "status", "--porcelain", "--", name) === "";
  } catch {
    return false;
  }
}

/** True if a server copy of the repository, as last seen, has this commit. */
export function isPushed(folder: string, hash: string) {
  return git(folder, "branch", "--remotes", "--contains", hash) !== "";
}

function isOlder(folder: string, hash: string, than: string) {
  if (hash === than) return false;
  try {
    git(folder, "merge-base", "--is-ancestor", hash, than);
    return true;
  } catch {
    return false;
  }
}

/** Gathers what `orderProblems` needs to judge the order of events. */
export function gatherEvidence(
  predictionFile: string,
  treatedFile: string,
  recordings: Evidence["recordings"],
): Evidence {
  const folder = path.dirname(predictionFile);
  const predictionCommits = commitsOf(predictionFile);
  const firstTreated = commitsOf(treatedFile).at(-1)?.hash;
  return {
    predictionCommits,
    predictionUnchanged: isCommitted(predictionFile),
    recordings,
    commitsAfterTreated: firstTreated
      ? predictionCommits
          .map(({ hash }) => hash)
          .filter((hash) => !isOlder(folder, hash, firstTreated))
      : [],
  };
}

const PROJECT = fileURLToPath(new URL("..", import.meta.url));
/** Everything that can change a prediction or a reading. */
const CODE = ["src/acoustics", "src/real-room", "src/room.ts"];

/** Which simulator made a prediction, so that anyone can run it again. */
export function simulatorVersion() {
  const files = CODE.flatMap((entry) =>
    entry.endsWith(".ts")
      ? [entry]
      : readdirSync(path.join(PROJECT, entry))
          .filter((name) => name.endsWith(".ts") && !name.includes(".test."))
          .sort()
          .map((name) => `${entry}/${name}`),
  );
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(file).update(readFileSync(path.join(PROJECT, file)));
  }
  return {
    commit: git(PROJECT, "log", "-1", "--format=%H", "--", ...CODE),
    filesSha256: hash.digest("hex"),
    uncommittedChanges:
      git(PROJECT, "status", "--porcelain", "--", ...CODE) !== "",
  };
}
