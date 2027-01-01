import {
  CanvasTexture,
  ClampToEdgeWrapping,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";
import type { Material } from "@/room";

/** Draws one tile. The canvas is scaled, so every number is in meters. */
type Paint = (pen: CanvasRenderingContext2D, width: number, height: number) => void;
type Pattern = {
  /** The size of one tile, in meters. */
  width: number;
  height: number;
  color: string;
  paint?: Paint;
};

/** A fixed list of even-looking numbers, so that a room looks the same each time. */
function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function specks(
  pen: CanvasRenderingContext2D,
  width: number,
  height: number,
  colors: string[],
  count: number,
  size: number,
) {
  const random = randomFrom(7);
  for (let i = 0; i < count; i++) {
    pen.fillStyle = colors[i % colors.length];
    const side = size * (0.5 + random());
    pen.fillRect(random() * (width - side), random() * (height - side), side, side);
  }
}

/** Lines along the bottom and left edges of each cell, like grout. */
function grid(
  pen: CanvasRenderingContext2D,
  width: number,
  height: number,
  cell: number,
  line: number,
  color: string,
) {
  pen.fillStyle = color;
  for (let x = 0; x < width - 0.001; x += cell) pen.fillRect(x, 0, line, height);
  for (let y = 0; y < height - 0.001; y += cell) pen.fillRect(0, y, width, line);
}

/** Courses of brick or block, each one shifted by half a brick. */
function courses(
  brick: [width: number, height: number],
  joint: number,
  colors: string[],
): Paint {
  return (pen, width, height) => {
    const random = randomFrom(3);
    const perRow = Math.round(width / brick[0]);
    const rows = Math.round(height / brick[1]);
    for (let row = 0; row < rows; row++) {
      const shift = row % 2 === 0 ? 0 : -brick[0] / 2;
      const tones = Array.from(
        { length: perRow },
        () => colors[Math.floor(random() * colors.length)],
      );
      // One more on shifted rows: the last brick is the other half of the first.
      for (let i = 0; i <= perRow; i++) {
        pen.fillStyle = tones[i % perRow];
        pen.fillRect(
          shift + i * brick[0] + joint / 2,
          row * brick[1] + joint / 2,
          brick[0] - joint,
          brick[1] - joint,
        );
      }
    }
  };
}

/** Boards side by side, running up the tile. */
function boards(board: number, gap: number, colors: string[], ends: boolean): Paint {
  return (pen, width, height) => {
    const random = randomFrom(11);
    for (let i = 0; i * board < width - 0.001; i++) {
      pen.fillStyle = colors[i % colors.length];
      pen.fillRect(i * board, 0, board, height);
      if (ends) {
        const split = height * (0.15 + 0.7 * random());
        pen.fillStyle = colors[(i + 2) % colors.length];
        pen.fillRect(i * board, 0, board, split);
        pen.fillStyle = "rgb(80 50 20 / 0.45)";
        pen.fillRect(i * board, split, board, gap);
      }
      pen.fillStyle = "rgb(80 50 20 / 0.45)";
      pen.fillRect(i * board, 0, gap, height);
    }
  };
}

/** Flat colors with just enough drawn on top to tell the materials apart. */
const PATTERNS: Record<Material, Pattern> = {
  drywall: { width: 1, height: 1, color: "#f6f3ec" },
  plaster: {
    width: 2,
    height: 2,
    color: "#efe6d4",
    paint: (pen, width, height) => {
      const random = randomFrom(5);
      pen.lineWidth = 0.02;
      pen.strokeStyle = "rgb(150 125 85 / 0.16)";
      for (let i = 0; i < 46; i++) {
        const radius = 0.1 + random() * 0.14;
        const from = random() * Math.PI * 2;
        pen.beginPath();
        pen.arc(
          radius + random() * (width - 2 * radius),
          radius + random() * (height - 2 * radius),
          radius,
          from,
          from + 1.6,
        );
        pen.stroke();
      }
    },
  },
  brick: {
    width: 0.86,
    height: 0.6,
    color: "#dccbb9",
    paint: courses([0.215, 0.075], 0.012, ["#b9674c", "#b05f46", "#c27355", "#aa5a43"]),
  },
  "painted-brick": {
    width: 0.8,
    height: 0.8,
    color: "#c6d0d1",
    paint: courses([0.4, 0.2], 0.014, ["#edf0ec", "#e9edea", "#f0f2ee"]),
  },
  concrete: {
    width: 2.4,
    height: 2.4,
    color: "#c3c8c9",
    paint: (pen, width, height) => {
      specks(pen, width, height, ["#b9bfc0", "#cdd1d1"], 500, 0.018);
      grid(pen, width, height, 1.2, 0.012, "#a7aeb0");
      pen.fillStyle = "#98a0a2";
      for (const x of [0.3, 0.9, 1.5, 2.1]) {
        for (const y of [0.3, 0.9, 1.5, 2.1]) {
          pen.beginPath();
          pen.arc(x, y, 0.016, 0, Math.PI * 2);
          pen.fill();
        }
      }
    },
  },
  tile: {
    width: 0.6,
    height: 0.6,
    color: "#dfe8e4",
    paint: (pen, width, height) => {
      pen.fillStyle = "#d6e1dd";
      pen.fillRect(0.3, 0, 0.3, 0.3);
      pen.fillRect(0, 0.3, 0.3, 0.3);
      grid(pen, width, height, 0.3, 0.009, "#a9bab6");
    },
  },
  glass: {
    width: 1.2,
    height: 2.4,
    color: "#bcd9ee",
    paint: (pen, width, height) => {
      pen.fillStyle = "rgb(255 255 255 / 0.3)";
      for (const [x, band] of [[0.25, 0.22], [0.56, 0.08]]) {
        pen.beginPath();
        pen.moveTo(x, 0);
        pen.lineTo(x + band, 0);
        pen.lineTo(x + band + 0.35, height);
        pen.lineTo(x + 0.35, height);
        pen.fill();
      }
      pen.fillStyle = "#6f8ba3";
      pen.fillRect(0, 0, 0.045, height);
      pen.fillRect(0, 0, width, 0.045);
    },
  },
  "wood-panel": {
    width: 0.9,
    height: 2.4,
    color: "#c99a67",
    paint: boards(0.15, 0.01, ["#c99a67", "#c4935f", "#cfa16f"], false),
  },
  "wood-floor": {
    width: 0.96,
    height: 2.4,
    color: "#d0a474",
    paint: boards(0.12, 0.006, ["#d0a474", "#c89a69", "#d6ad80", "#cc9f6e"], true),
  },
  vinyl: {
    width: 0.6,
    height: 0.6,
    color: "#d9d6c8",
    paint: (pen, width, height) => {
      pen.fillStyle = "#cfccbc";
      pen.fillRect(0.3, 0, 0.3, 0.3);
      pen.fillRect(0, 0.3, 0.3, 0.3);
      specks(pen, width, height, ["#c2bfae", "#e5e2d6"], 70, 0.01);
    },
  },
  carpet: {
    width: 1,
    height: 1,
    color: "#8c9db0",
    paint: (pen, width, height) =>
      specks(pen, width, height, ["#8192a6", "#98a8ba", "#8899ad"], 5200, 0.014),
  },
  "acoustic-tile": {
    width: 0.61,
    height: 0.61,
    color: "#f4f4ef",
    paint: (pen, width, height) => {
      specks(pen, width, height, ["#d5d8d4", "#e2e4e0"], 130, 0.009);
      grid(pen, width, height, 0.61, 0.024, "#b9c3c6");
    },
  },
  curtain: {
    width: 0.56,
    height: 1,
    color: "#7f93ae",
    paint: (pen, width, height) => {
      const fold = width / 4;
      for (let i = 0; i < 4; i++) {
        const shade = pen.createLinearGradient(i * fold, 0, (i + 1) * fold, 0);
        shade.addColorStop(0, "#64799a");
        shade.addColorStop(0.45, "#93a6bf");
        shade.addColorStop(1, "#64799a");
        pen.fillStyle = shade;
        pen.fillRect(i * fold, 0, fold, height);
      }
    },
  },
};

const MAX_PIXELS = 1024;

function draw(pixelsWide: number, pixelsHigh: number, paint: Paint, w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = pixelsWide;
  canvas.height = pixelsHigh;
  const pen = canvas.getContext("2d");
  if (pen) {
    // The y axis points up, the same as on a wall.
    pen.setTransform(pixelsWide / w, 0, 0, -pixelsHigh / h, 0, pixelsHigh);
    paint(pen, w, h);
  }
  return new CanvasTexture(canvas);
}

/** A material at its real size, repeated over a surface from its lower left corner. */
export function materialTexture(
  material: Material,
  width: number,
  height: number,
  anisotropy: number,
): Texture {
  const pattern = PATTERNS[material];
  const scale = Math.min(512, MAX_PIXELS / Math.max(pattern.width, pattern.height));
  const texture = draw(
    Math.round(pattern.width * scale),
    Math.round(pattern.height * scale),
    (pen, w, h) => {
      pen.fillStyle = pattern.color;
      pen.fillRect(0, 0, w, h);
      pattern.paint?.(pen, w, h);
    },
    pattern.width,
    pattern.height,
  );
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(width / pattern.width, height / pattern.height);
  texture.anisotropy = anisotropy;
  return texture;
}

/** Darker toward the corners of a surface, where less light reaches. */
export function cornerShade(width: number, height: number): Texture {
  const scale = 128 / Math.max(width, height);
  const texture = draw(
    Math.max(8, Math.round(width * scale)),
    Math.max(8, Math.round(height * scale)),
    (pen, w, h) => {
      pen.fillStyle = "#ffffff";
      pen.fillRect(0, 0, w, h);
      const reach = Math.min(1.1, w / 2, h / 2);
      for (const [x0, y0, x1, y1] of [
        [0, 0, reach, 0],
        [w, 0, w - reach, 0],
        [0, 0, 0, reach],
        [0, h, 0, h - reach],
      ]) {
        const shade = pen.createLinearGradient(x0, y0, x1, y1);
        shade.addColorStop(0, "rgb(0 0 0 / 0.2)");
        shade.addColorStop(0.35, "rgb(0 0 0 / 0.07)");
        shade.addColorStop(1, "rgb(0 0 0 / 0)");
        pen.fillStyle = shade;
        pen.fillRect(0, 0, w, h);
      }
    },
    width,
    height,
  );
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  return texture;
}

/** The share of `softShadow` on each side that fades out. */
export const SHADOW_EDGE = 0.25;

/** A soft dark square. Stretch only its middle to keep the edges even. */
export function softShadow(): Texture {
  const texture = draw(
    64,
    64,
    (pen) => {
      const pixels = pen.createImageData(64, 64);
      for (let i = 0; i < 64 * 64; i++) {
        const inset = (n: number) =>
          Math.min(1, Math.min(n + 0.5, 63.5 - n) / 64 / SHADOW_EDGE);
        const [x, y] = [inset(i % 64), inset(Math.floor(i / 64))];
        const smooth = (n: number) => n * n * (3 - 2 * n);
        pixels.data.set([20, 30, 50, 255 * smooth(x) * smooth(y)], i * 4);
      }
      pen.putImageData(pixels, 0, 0);
    },
    1,
    1,
  );
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
