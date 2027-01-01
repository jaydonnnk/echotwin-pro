import type { Material, OpeningKind } from "@/room";

/** Octave bands in Hz. Every `Bands` value lists them in this order. */
export const BANDS = [500, 1000, 2000, 4000] as const;
export type Bands = readonly [number, number, number, number];

export type Absorption = {
  /** Share of the sound absorbed at each hit: 0 is none, 1 is all. */
  values: Bands;
  /** The row name, as the source prints it. */
  row: string;
  source: string;
  /** Set when no source lists this item, so a similar one stands in for it. */
  standIn?: string;
};

// Every value below was read from these pages on January 2, 2027.
const SENGPIEL = "https://sengpielaudio.com/calculator-RT60Coeff.htm";
const AKUSTIK = "https://www.acoustic.ua/st/web_absorption_data_eng.pdf";

export const MATERIAL_ABSORPTION: Record<Material, Absorption> = {
  drywall: {
    values: [0.05, 0.04, 0.07, 0.09],
    row: 'Sheetrock 1/2" 16" on center',
    source: SENGPIEL,
  },
  plaster: {
    values: [0.02, 0.03, 0.04, 0.05],
    row: "Plaster: smooth on tile/brick",
    source: SENGPIEL,
  },
  // Bare coarse block absorbs far more: 0.31, 0.29, 0.39, 0.25 on the same page.
  brick: {
    values: [0.03, 0.04, 0.05, 0.07],
    row: "Brick: unglazed",
    source: SENGPIEL,
  },
  // Block is the usual school wall. Painted brick absorbs less: 0.02 to 0.03.
  "painted-brick": {
    values: [0.06, 0.07, 0.09, 0.08],
    row: "Concrete block - painted",
    source: SENGPIEL,
  },
  concrete: {
    values: [0.015, 0.02, 0.02, 0.02],
    row: "concrete or tile",
    source: SENGPIEL,
  },
  tile: {
    values: [0.01, 0.01, 0.02, 0.02],
    row: "Marble/Tile",
    source: SENGPIEL,
  },
  glass: {
    values: [0.04, 0.03, 0.02, 0.02],
    row: "Glass: 1/4'' plate large",
    source: SENGPIEL,
  },
  "wood-panel": {
    values: [0.17, 0.09, 0.1, 0.11],
    row: "Wood: 3/8'' plywood panel",
    source: SENGPIEL,
  },
  "wood-floor": {
    values: [0.1, 0.07, 0.06, 0.07],
    row: "wood on joists",
    source: SENGPIEL,
  },
  vinyl: {
    values: [0.03, 0.03, 0.03, 0.02],
    row: "linoleum/vinyl tile on concrete",
    source: SENGPIEL,
  },
  carpet: {
    values: [0.14, 0.37, 0.6, 0.65],
    row: "carpet on concrete",
    source: SENGPIEL,
  },
  "acoustic-tile": {
    values: [0.72, 0.92, 0.88, 0.75],
    row: "Acoustic Ceiling Tiles",
    source: SENGPIEL,
  },
  curtain: {
    values: [0.55, 0.72, 0.7, 0.65],
    row: "Curtain: 18 oz/sq yd fabric molleton",
    source: SENGPIEL,
  },
};

/** `null` means the kind says nothing about the material, so the wall's is used. */
export const OPENING_ABSORPTION: Record<OpeningKind, Absorption | null> = {
  door: {
    values: [0.06, 0.08, 0.1, 0.1],
    row: "Solid timber door",
    source: AKUSTIK,
  },
  window: {
    values: [0.18, 0.12, 0.07, 0.04],
    row: "Glass: window",
    source: SENGPIEL,
  },
  whiteboard: {
    values: [0.04, 0.03, 0.02, 0.02],
    row: "Glass: 1/4'' plate large",
    source: SENGPIEL,
    standIn: "No table lists whiteboards, so plate glass stands in: hard, smooth, and sealed.",
  },
  other: null,
};

/**
 * Sound lost to the air itself, in dB per km, at 20 °C and 50% humidity.
 * It is small in soft rooms, but matters in large, hard ones.
 */
export const AIR_ABSORPTION = {
  values: [2.73, 4.66, 9.86, 29.4] as Bands,
  row: "20 °C, 50%",
  source:
    "https://en.wikibooks.org/wiki/Engineering_Acoustics/Outdoor_Sound_Propagation",
};
