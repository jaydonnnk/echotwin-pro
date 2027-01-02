import type { Absorption } from "@/acoustics/absorption";

/*
 * Treatments a school can buy. Every price and absorption value below was read
 * from the seller's own page on the `CHECKED` date. Prices are in US dollars and
 * leave out sales tax. Items without a published fire rating are left out.
 */

const FOOT = 0.3048;
export const CHECKED = "2027-01-02";

export type Treatment = {
  name: string;
  seller: string;
  /** The page with the price and the absorption table. */
  source: string;
  /** Upright size in meters. Any panel may also be turned on its side. */
  width: number;
  height: number;
  inches: number;
  absorption: Absorption;
  /** Panels are sold in packs of this many. */
  pack: number;
  /** Dollars for one pack. */
  price: number;
  /** Dollars of fixings for each panel, where the seller sells them. */
  fixings: { wall: number; ceiling: number };
  fixingsNote: { wall: string; ceiling: string };
  fixingsSource?: string;
  shipping: "free" | "extra";
  fireRating: string;
};

const ATS_PET =
  "https://www.atsacoustics.com/ats-polyester-acoustic-panel-24-x-48-x-1.html";
const ATS_2X4 =
  "https://www.atsacoustics.com/item--ATS-Hardened-Edge-Acoustic-Panel-24-x-48-x-2--1263.html";
const ATS_2X2 =
  "https://www.atsacoustics.com/item--ATS-Hardened-Edge-Acoustic-Panel-24-x-24-x-2--1262.html";
const NETWELL = "https://www.controlnoise.com/product/felt-panels/";

const CLASS_A = "Class A, ASTM E84";

const fabricPanel = {
  seller: "ATS Acoustics",
  inches: 2,
  pack: 1,
  fixings: { wall: 4, ceiling: 6 },
  fixingsNote: {
    wall: "Includes the seller's snap-on wall anchors.",
    ceiling: "Includes the seller's ceiling anchors.",
  },
  shipping: "free",
  fireRating: `${CLASS_A} (fabric)`,
} as const;
const fabricAbsorption = (source: string): Absorption => ({
  values: [1.18, 1.09, 1.07, 1.08],
  row: "Absorption Coefficients, tested by RAL",
  source,
});

const feltPanel = {
  seller: "NetWell",
  source: NETWELL,
  width: 4 * FOOT,
  height: 8 * FOOT,
  fixings: { wall: 0, ceiling: 0 },
  fixingsNote: {
    wall: "Adhesive, clips, or screws are extra.",
    ceiling: "Adhesive, clips, or screws are extra.",
  },
  shipping: "extra",
  fireRating: "Class A",
} as const;

export const CATALOG = {
  "felt-1in": {
    ...feltPanel,
    name: "Felt panel, 4 x 8 ft, 1 in",
    inches: 1,
    pack: 4,
    price: 580,
    absorption: {
      values: [0.59, 0.94, 1.04, 1.02],
      row: 'Sound Test Results, 1" Thick, Type "A" mounting',
      source: NETWELL,
    },
  },
  "felt-2in": {
    ...feltPanel,
    name: "Felt panel, 4 x 8 ft, 2 in",
    inches: 2,
    pack: 3,
    price: 795,
    absorption: {
      values: [1.08, 1.11, 1.04, 1.04],
      row: 'Sound Test Results, 2" Thick, Type "A" mounting',
      source: NETWELL,
    },
  },
  "polyester-1in": {
    name: "Polyester panel, 2 x 4 ft, 1 in",
    seller: "ATS Acoustics",
    source: ATS_PET,
    width: 2 * FOOT,
    height: 4 * FOOT,
    inches: 1,
    absorption: {
      values: [0.71, 0.99, 1.03, 1.01],
      row: "Sound Absorption (Hz), ASTM C 423-09",
      source: ATS_PET,
    },
    pack: 1,
    price: 61.99,
    // Wall anchors come with the panel. A ceiling panel needs 4 at $2.66.
    fixings: { wall: 0, ceiling: 10.64 },
    fixingsNote: {
      wall: "Wall anchors are included.",
      ceiling: "Includes 4 ceiling anchors for each panel. Their shipping is extra.",
    },
    fixingsSource: "https://www.atsacoustics.com/rotofast-PET-Cloud.html",
    shipping: "free",
    fireRating: CLASS_A,
  },
  "fabric-2x4-2in": {
    ...fabricPanel,
    name: "Fabric-wrapped fiberglass panel, 2 x 4 ft, 2 in",
    source: ATS_2X4,
    width: 2 * FOOT,
    height: 4 * FOOT,
    price: 117.99,
    absorption: fabricAbsorption(ATS_2X4),
  },
  "fabric-2x2-2in": {
    ...fabricPanel,
    name: "Fabric-wrapped fiberglass panel, 2 x 2 ft, 2 in",
    source: ATS_2X2,
    width: 2 * FOOT,
    height: 2 * FOOT,
    price: 74.99,
    absorption: fabricAbsorption(ATS_2X2),
  },
} satisfies Record<string, Treatment>;

export type TreatmentId = keyof typeof CATALOG;
export const TREATMENT_IDS = Object.keys(CATALOG) as [
  TreatmentId,
  ...TreatmentId[],
];
export const treatment = (id: TreatmentId): Treatment => CATALOG[id];

/** NetWell adds this to any order of fewer than 3 boxes. */
export const SMALL_ORDER = {
  seller: "NetWell",
  boxes: 3,
  fee: 165,
  source: NETWELL,
} as const;
