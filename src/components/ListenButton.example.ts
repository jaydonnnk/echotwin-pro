import type { Absorption } from "@/acoustics/absorption";
import type { Panel } from "@/acoustics/simulate";
import type { Room } from "@/room";

/** What the bare room is compared with. Step 3b will pass in Gemini's layout. */
export type Treatment = {
  /** Names the button, such as "Example treatment". */
  name: string;
  /** One or two plain sentences on what was added to the room. */
  description: string;
  panels: readonly Panel[];
};

/** Read from this page on January 2, 2027. */
export const EXAMPLE_ABSORPTION: Absorption = {
  values: [0.99, 0.99, 0.99, 0.99],
  row: "Fiberglass: 2'' 703 no airspace",
  source: "https://sengpielaudio.com/calculator-RT60Coeff.htm",
};

/** The ceiling is used because doors, windows, and whiteboards are never on it. */
const SHARE_OF_EACH_SIDE = 0.8;
const SQUARE_FEET = 1 / 0.3048 ** 2;

/**
 * A stand-in until real layouts exist: one sheet in the middle of the ceiling.
 * It was not chosen for the room, its price, or what is already up there.
 */
export function exampleTreatment({ width, length }: Room): Treatment {
  const margin = (1 - SHARE_OF_EACH_SIDE) / 2;
  const panel: Panel = {
    surface: "ceiling",
    left: width * margin,
    bottom: length * margin,
    width: width * SHARE_OF_EACH_SIDE,
    height: length * SHARE_OF_EACH_SIDE,
    absorption: EXAMPLE_ABSORPTION.values,
  };
  const area = Math.round(panel.width * panel.height * SQUARE_FEET);
  return {
    name: "Example treatment",
    description: `The example is ${area} sq ft of 2-inch fiberglass panels on the ceiling. It shows what treatment can do, and is not a recommendation for your room.`,
    panels: [panel],
  };
}
