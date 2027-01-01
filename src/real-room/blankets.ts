import type { Absorption } from "@/acoustics/absorption";

/**
 * How much sound a hung blanket or duvet absorbs, as a low and a high case.
 *
 * No published table lists household blankets or duvets, so the closest curtain,
 * banner, and felt rows stand in for them. Two things decide how much hung cloth
 * absorbs: its weight or thickness, and the air gap behind it. The low case is the
 * thinner cloth flat against the wall, and the high case is the thicker cloth, or
 * the same cloth with an air gap. A blanket hung by its top edge lies between the
 * two, because it touches the wall in some places and hangs clear in others.
 *
 * Every value was read from these pages on January 2, 2027.
 */
const SFU =
  "https://www.sfu.ca/sonic-studio-webdav/cmns/Handbook/Absorption_Coefficient.html";
const AKUSTIK = "https://www.acoustic.ua/st/web_absorption_data_eng.pdf";

export type BlanketKind = "blanket" | "duvet";
export type BlanketAbsorption = {
  low: Absorption;
  high: Absorption;
  /** Why these two rows fit, in plain words. Saved with every prediction. */
  why: string;
};

export const BLANKET_ABSORPTION: Record<BlanketKind, BlanketAbsorption> = {
  blanket: {
    low: {
      // The page lists 512, 1024, 2048, and 4096 Hz, which is close enough.
      values: [0.11, 0.18, 0.3, 0.44],
      row: "Draperies hung straight, in contact with wall, cotton fabric, 10 oz. per square yard",
      source: SFU,
    },
    high: {
      values: [0.7, 0.74, 0.88, 0.89],
      row: "Acoustic banner, 0.5 kg/m2 wool serge, 100mm from wall",
      source: AKUSTIK,
    },
    why: "One layer of blanket is cloth of about 0.3 to 0.5 kg per square meter. The low case is 0.34 kg cotton flat on the wall. The high case is 0.5 kg wool with a 100 mm air gap.",
  },
  duvet: {
    low: {
      values: [0.35, 0.45, 0.4, 0.44],
      row: "Draperies hung straight, in contact with wall, velour, 18 oz. per square yard",
      source: SFU,
    },
    high: {
      values: [0.7, 0.85, 0.95, 0.85],
      row: "Muslin covered cotton felt 25mm",
      source: AKUSTIK,
    },
    why: "A duvet, a quilt, or a blanket folded double is thicker than one layer. The low case is heavy 0.61 kg velour flat on the wall, because a tight cover can keep sound out of the filling. The high case is 25 mm of cotton filling under a thin cotton cover.",
  },
};
