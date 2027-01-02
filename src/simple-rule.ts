import { simulate } from "@/acoustics/simulate";
import { treatment, TREATMENT_IDS, type TreatmentId } from "@/catalog";
import {
  blockedReason,
  openingsOn,
  orderFor,
  panelSize,
  panelsOf,
  surfaceSize,
  reachesTarget,
  type Placement,
  type ScoredAttempt,
} from "@/layout";
import { WALLS, type Room, type Surface } from "@/room";

/*
 * The fair baseline for Gemini: no AI, and one kind of panel. It puts the
 * absorption that goes furthest for the money on the largest free wall, then on
 * the next one, and on the ceiling last. It stops once the target is reached.
 */

const area = (rects: readonly { width: number; height: number }[]) =>
  rects.reduce((sum, { width, height }) => sum + width * height, 0);

/** Panels in rows from the top down, going around openings. Keeps the fullest try. */
function fillSurface(room: Room, surface: Surface, id: TreatmentId): Placement[] {
  const size = surfaceSize(room, surface);
  const openings = openingsOn(room, surface);
  const tops = [size.height, ...openings.map((opening) => opening.bottom)];
  let best: Placement[] = [];
  for (const turned of [false, true]) {
    const panel = panelSize(id, turned);
    for (const top of tops) {
      const placed: Placement[] = [];
      const addRow = (bottom: number) => {
        let left = 0;
        while (left + panel.width <= size.width + 1e-9) {
          const inTheWay = openings.find(
            (o) =>
              o.left < left + panel.width - 1e-9 &&
              left < o.left + o.width - 1e-9 &&
              o.bottom < bottom + panel.height - 1e-9 &&
              bottom < o.bottom + o.height - 1e-9,
          );
          if (inTheWay) {
            left = inTheWay.left + inTheWay.width;
          } else {
            placed.push({ treatment: id, surface, left, bottom, ...panel });
            left += panel.width;
          }
        }
      };
      // Rows down from `top`, and then any that fit above it.
      for (let row = top - panel.height; row >= -1e-9; row -= panel.height) {
        addRow(Math.max(0, row));
      }
      for (let row = top; row + panel.height <= size.height + 1e-9; row += panel.height) {
        addRow(row);
      }
      if (placed.length > best.length) best = placed;
    }
  }
  return best;
}

/** Every place one kind of panel can go, in the order the rule fills them. */
function placesFor(room: Room, id: TreatmentId): Placement[] {
  const free = (surface: Surface) => {
    const { width, height } = surfaceSize(room, surface);
    return width * height - area(openingsOn(room, surface));
  };
  const walls = [...WALLS].sort((a, b) => free(b) - free(a));
  return [...walls, "ceiling" as const]
    .filter((surface) => blockedReason(room, surface) === null)
    .flatMap((surface) => fillSurface(room, surface, id));
}

/** The absorbing area of some panels, averaged over the headline bands. */
function absorbs(placements: readonly Placement[]) {
  return placements.reduce((sum, { treatment: id, width, height }) => {
    const [a, b, c] = treatment(id).absorption.values.map((v) => Math.min(1, v));
    return sum + (width * height * (a + b + c)) / 3;
  }, 0);
}

/** As many of the places, in order, as the budget pays for. */
function affordable(places: readonly Placement[], budget: number): Placement[] {
  let count = places.length;
  while (count > 0 && orderFor(places.slice(0, count)).total > budget) count--;
  return places.slice(0, count);
}

/** Uses as few of the panels as reach the target, or all of them if none do. */
function trimToTarget(room: Room, placements: Placement[], idea: string): ScoredAttempt {
  const score = (count: number): ScoredAttempt => {
    const used = placements.slice(0, count);
    return {
      idea,
      placements: used,
      cost: orderFor(used).total,
      result: simulate(room, panelsOf(used)),
    };
  };
  let best = score(placements.length);
  if (!reachesTarget(best.result)) return best;
  let tooFew = 0;
  while (best.placements.length - tooFew > 1) {
    const middle = Math.floor((best.placements.length + tooFew) / 2);
    const attempt = score(middle);
    if (reachesTarget(attempt.result)) best = attempt;
    else tooFew = middle;
  }
  // Panels left over in a pack are already paid for, so put them up too.
  let count = best.placements.length;
  const costs = (n: number) => orderFor(placements.slice(0, n)).total;
  while (count < placements.length && costs(count + 1) <= best.cost) count++;
  return count > best.placements.length ? score(count) : best;
}

const IDEA = "One kind of panel, on the largest free wall first.";

/** The rule's plan for a budget, or `null` if the budget buys nothing that fits. */
export function simpleRule(room: Room, budget: number): ScoredAttempt | null {
  const choices = TREATMENT_IDS.map((id) => affordable(placesFor(room, id), budget))
    .filter((placements) => placements.length > 0)
    .sort(
      (a, b) =>
        absorbs(b) - absorbs(a) || orderFor(a).total - orderFor(b).total,
    );
  return choices.length > 0 ? trimToTarget(room, choices[0], IDEA) : null;
}

/** What the rule would spend to reach the target, or `null` if it cannot. */
export function costToReachTarget(room: Room): number | null {
  const choices = TREATMENT_IDS.map((id) => placesFor(room, id))
    .filter((placements) => placements.length > 0)
    .sort(
      (a, b) => orderFor(a).total / absorbs(a) - orderFor(b).total / absorbs(b),
    );
  for (const placements of choices) {
    const plan = trimToTarget(room, placements, IDEA);
    if (reachesTarget(plan.result)) return plan.cost;
  }
  return null;
}
