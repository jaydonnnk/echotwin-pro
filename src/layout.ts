import * as z from "zod";
import type { Panel, SimResult } from "@/acoustics/simulate";
import { SMALL_ORDER, treatment, TREATMENT_IDS, type TreatmentId } from "@/catalog";
import {
  MATERIAL_LABELS,
  openingName,
  SURFACE_LABELS,
  SURFACES,
  wallWidth,
  type Material,
  type Opening,
  type Room,
  type Surface,
} from "@/room";

/*
 * Layouts of treatment panels, and the checks that code makes before the
 * simulator scores one. Lengths are in meters, measured the same way as `Panel`.
 */

/** Modeled reverb is compared with this, in seconds. */
export const TARGET_SECONDS = 0.6;
export const MIN_BUDGET = 50;
export const MAX_BUDGET = 50_000;
/** Far more than any real plan. It only bounds the work for one layout. */
export const MAX_PANELS = 400;

/** One panel in its place. */
export type Placement = Omit<Panel, "absorption"> & { treatment: TreatmentId };

/*
 * These shapes are sent to Gemini, so they hold no number or length limits.
 * See the note in `room.ts`. `checkLayout` enforces the limits.
 */
export const groupShape = z.object({
  treatment: z.enum(TREATMENT_IDS),
  surface: z.enum(SURFACES),
  left: z.number().describe("Left edge of the group, in meters"),
  bottom: z.number().describe("Lower edge of the group, in meters"),
  columns: z.number().describe("Panels side by side, a whole number"),
  rows: z.number().describe("Panels stacked, a whole number"),
  gap: z.number().describe("Space between neighboring panels, in meters"),
  turned: z
    .boolean()
    .describe("True to lay each panel on its side, which swaps width and height"),
});
export const layoutShape = z.object({
  idea: z
    .string()
    .describe("Why this layout is worth trying, in one short plain sentence"),
  groups: z.array(groupShape),
});
export type Group = z.infer<typeof groupShape>;
export type Layout = z.infer<typeof layoutShape>;

/** Why a layout was refused: in plain words, and in meters for Gemini. */
export type Problem = { message: string; detail: string };

export type OrderLine = {
  treatment: TreatmentId;
  panels: number;
  packs: number;
  /** Panels and their fixings, in dollars. */
  cost: number;
};
export type Order = { lines: OrderLine[]; fee: number; total: number };

export type PlanAttempt = {
  idea: string;
  placements: Placement[];
  cost: number;
} & (
  | { result: SimResult; problems?: undefined }
  | { problems: Problem[]; result?: undefined }
);
export type ScoredAttempt = Extract<PlanAttempt, { result: SimResult }>;

type Rect = Pick<Panel, "left" | "bottom" | "width" | "height">;

/** Slack for rounded numbers. Touching edges are not an overlap. */
const TOLERANCE = 0.005;

const overlap = (a: Rect, b: Rect, slack = TOLERANCE) =>
  a.left < b.left + b.width - slack &&
  b.left < a.left + a.width - slack &&
  a.bottom < b.bottom + b.height - slack &&
  b.bottom < a.bottom + a.height - slack;

export function surfaceSize(room: Room, surface: Surface) {
  return surface === "floor" || surface === "ceiling"
    ? { width: room.width, height: room.length }
    : { width: wallWidth(room, surface), height: room.height };
}

/** Panels cannot be fixed to these, or would cover something that absorbs already. */
const NO_MOUNTING: readonly Material[] = ["glass", "curtain", "acoustic-tile"];

/** Why nothing can be mounted on a surface, or `null` if panels may go there. */
export function blockedReason(room: Room, surface: Surface): string | null {
  if (surface === "floor") return "Panels cannot go on the floor.";
  const material = room.surfaces[surface];
  return NO_MOUNTING.includes(material)
    ? `The ${SURFACE_LABELS[surface].toLowerCase()} cannot hold panels, because it is ${MATERIAL_LABELS[material].toLowerCase()}.`
    : null;
}

export const openingsOn = (room: Room, surface: Surface) =>
  room.openings.filter((opening) => opening.wall === surface);

/** The size of one panel as placed. */
export function panelSize(id: TreatmentId, turned: boolean) {
  const { width, height } = treatment(id);
  return turned ? { width: height, height: width } : { width, height };
}

export function placementsOf(groups: readonly Group[]): Placement[] {
  return groups.flatMap(
    ({ treatment: id, surface, left, bottom, columns, rows, gap, turned }) => {
      const size = panelSize(id, turned);
      return Array.from({ length: columns * rows }, (_, i) => ({
        treatment: id,
        surface,
        left: left + (i % columns) * (size.width + gap),
        bottom: bottom + Math.floor(i / columns) * (size.height + gap),
        ...size,
      }));
    },
  );
}

export const panelsOf = (placements: readonly Placement[]): Panel[] =>
  placements.map(({ treatment: id, ...place }) => ({
    ...place,
    absorption: treatment(id).absorption.values,
  }));

const cents = (dollars: number) => Math.round(dollars * 100);

/** What to buy for a layout. Panels come in whole packs. */
export function orderFor(placements: readonly Placement[]): Order {
  let smallOrderBoxes = 0;
  const lines = TREATMENT_IDS.flatMap((id): OrderLine[] => {
    const used = placements.filter((placement) => placement.treatment === id);
    if (used.length === 0) return [];
    const { pack, price, fixings, seller } = treatment(id);
    const packs = Math.ceil(used.length / pack);
    if (seller === SMALL_ORDER.seller) smallOrderBoxes += packs;
    const onCeiling = used.filter(({ surface }) => surface === "ceiling").length;
    const cost =
      packs * cents(price) +
      onCeiling * cents(fixings.ceiling) +
      (used.length - onCeiling) * cents(fixings.wall);
    return [{ treatment: id, panels: used.length, packs, cost: cost / 100 }];
  });
  const fee =
    smallOrderBoxes > 0 && smallOrderBoxes < SMALL_ORDER.boxes
      ? SMALL_ORDER.fee
      : 0;
  const total =
    lines.reduce((sum, line) => sum + cents(line.cost), cents(fee)) / 100;
  return { lines, fee, total };
}

const dollars = (amount: number) =>
  amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
const meters = (value: number) => String(Math.round(value * 1000) / 1000);
const spanOf = ({ left, bottom, width, height }: Rect) =>
  `left ${meters(left)} to ${meters(left + width)}, bottom ${meters(bottom)} to ${meters(bottom + height)}`;
const same = (text: string): Problem => ({ message: text, detail: text });

/** Problems with the numbers themselves, which must be fixed before any other check. */
function malformed(groups: readonly Group[]): Problem[] {
  if (groups.length === 0) return [same("The layout has no panels.")];
  const problems = groups.flatMap((group, i) => {
    const { left, bottom, gap, columns, rows } = group;
    const counts = [columns, rows];
    return [left, bottom, gap].every(Number.isFinite) &&
      gap >= 0 &&
      counts.every((n) => Number.isInteger(n) && n >= 1)
      ? []
      : [
          same(
            `Group ${i + 1} needs whole numbers of 1 or more for columns and rows, and a gap of 0 or more.`,
          ),
        ];
  });
  if (problems.length > 0) return problems;
  const count = groups.reduce((sum, { columns, rows }) => sum + columns * rows, 0);
  return count > MAX_PANELS
    ? [same(`${count} panels is too many. Use ${MAX_PANELS} or fewer.`)]
    : [];
}

/** Problems with where a group's panels are, apart from other groups. */
function misplaced(room: Room, group: Group, number: number): Problem[] {
  const { surface } = group;
  const blocked = blockedReason(room, surface);
  if (blocked) return [same(blocked)];

  const place = `the ${SURFACE_LABELS[surface].toLowerCase()}`;
  const size = surfaceSize(room, surface);
  const placements = placementsOf([group]);
  const last = placements[placements.length - 1];
  const whole: Rect = {
    left: group.left,
    bottom: group.bottom,
    width: last.left + last.width - group.left,
    height: last.bottom + last.height - group.bottom,
  };
  const problems: Problem[] = [];
  if (
    whole.left < -TOLERANCE ||
    whole.bottom < -TOLERANCE ||
    whole.left + whole.width > size.width + TOLERANCE ||
    whole.bottom + whole.height > size.height + TOLERANCE
  ) {
    problems.push({
      message: `Some panels run past the edge of ${place}.`,
      detail: `Group ${number} covers ${spanOf(whole)}, but ${place} is ${meters(size.width)} wide and ${meters(size.height)} high.`,
    });
  }
  for (const opening of openingsOn(room, surface)) {
    if (placements.some((placement) => overlap(placement, opening))) {
      const name = openingName(opening);
      problems.push({
        message: `Panels cover "${name}" on ${place}.`,
        detail: `Group ${number} covers "${name}" on ${place}, which is at ${spanOf(opening)}. The group covers ${spanOf(whole)}.`,
      });
    }
  }
  return problems;
}

export type CheckedLayout = {
  placements: Placement[];
  order: Order;
  /** Empty if the layout may be scored. */
  problems: Problem[];
};

/** Works out a layout's panels and cost, and everything that is wrong with it. */
export function checkLayout(
  room: Room,
  groups: readonly Group[],
  budget: number,
): CheckedLayout {
  const broken = malformed(groups);
  if (broken.length > 0) {
    return { placements: [], order: orderFor([]), problems: broken };
  }
  const placements = placementsOf(groups);
  const order = orderFor(placements);
  const problems = groups.flatMap((group, i) => misplaced(room, group, i + 1));

  const expanded = groups.map((group) => placementsOf([group]));
  expanded.forEach((first, i) =>
    expanded.slice(i + 1).forEach((second, j) => {
      const other = i + j + 2;
      if (
        groups[i].surface === groups[other - 1].surface &&
        first.some((a) => second.some((b) => overlap(a, b)))
      ) {
        const place = SURFACE_LABELS[groups[i].surface].toLowerCase();
        problems.push({
          message: `Some panels overlap each other on the ${place}.`,
          detail: `Groups ${i + 1} and ${other} overlap on the ${place}.`,
        });
      }
    }),
  );
  if (order.total > budget) {
    const text = `It costs ${dollars(order.total)}, which is ${dollars(order.total - budget)} over the budget.`;
    problems.push(same(text));
  }
  return {
    placements,
    order,
    problems: problems.filter(
      ({ detail }, i) => problems.findIndex((p) => p.detail === detail) === i,
    ),
  };
}

/** Judged on the two decimals that people see, so 0.60 s always counts. */
export const reachesTarget = ({ reverbTime }: SimResult) =>
  Math.round(reverbTime * 100) / 100 <= TARGET_SECONDS;

/** Reverb times closer than this sound the same, so the cheaper one wins. */
const SAME_SECONDS = 0.01;

/**
 * True if `a` is a better plan than `b`. Plans on target are compared by cost, and
 * others by echo. Whichever comes second settles a tie.
 */
export function isBetter(a: ScoredAttempt, b: ScoredAttempt) {
  const isReached = reachesTarget(a.result);
  if (isReached !== reachesTarget(b.result)) return isReached;
  const echo = a.result.reverbTime - b.result.reverbTime;
  const cost = a.cost - b.cost;
  const byCost = isReached || Math.abs(echo) < SAME_SECONDS;
  return byCost ? cost < 0 || (cost === 0 && echo < 0) : echo < 0;
}

/** The best attempt that passed every check, or `null` if none did. */
export function bestOf(attempts: readonly PlanAttempt[]): ScoredAttempt | null {
  return attempts.reduce<ScoredAttempt | null>(
    (best, attempt) =>
      attempt.result && (!best || isBetter(attempt, best)) ? attempt : best,
    null,
  );
}

/** The largest empty rectangles on a surface. They can overlap each other. */
export function freeAreas(room: Room, surface: Surface, smallest = 0.6): Rect[] {
  if (blockedReason(room, surface)) return [];
  const { width, height } = surfaceSize(room, surface);
  const blocks: Opening[] = openingsOn(room, surface);
  const levels = [
    ...new Set([0, height, ...blocks.flatMap((b) => [b.bottom, b.bottom + b.height])]),
  ]
    .filter((level) => level >= 0 && level <= height)
    .sort((a, b) => a - b);
  const areas: Rect[] = [];

  for (let low = 0; low < levels.length; low++) {
    for (let high = low + 1; high < levels.length; high++) {
      const band = { bottom: levels[low], height: levels[high] - levels[low] };
      if (band.height < smallest) continue;
      const isClear = (rect: Rect) => !blocks.some((b) => overlap(rect, b, 1e-9));
      const walls = blocks
        .filter((b) => overlap({ left: 0, width, ...band }, b, 1e-9))
        .sort((a, b) => a.left - b.left);
      let left = 0;
      for (const block of [...walls, { left: width, width: 0 }]) {
        const area = { left, width: block.left - left, ...band };
        left = Math.max(left, block.left + block.width);
        if (area.width < smallest) continue;
        // If the next level up or down is clear too, a taller area covers this.
        const taller = [
          [low - 1, high],
          [low, high + 1],
        ].some(
          ([from, to]) =>
            from >= 0 &&
            to < levels.length &&
            isClear({
              ...area,
              bottom: levels[from],
              height: levels[to] - levels[from],
            }),
        );
        if (!taller) areas.push(area);
      }
    }
  }
  return areas;
}
