import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineLoop,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  openingName,
  SURFACE_LABELS,
  SURFACES,
  WALLS,
  type Opening,
  type Room,
  type Surface,
} from "@/room";
import {
  cameraFor,
  CEILING_TILT,
  facesInward,
  limitView,
  startView,
  surfaceFrame,
  surfacePoint,
  type Patch,
  type Vec3,
  type View,
} from "./room-geometry";
import {
  cornerShade,
  materialTexture,
  SHADOW_EDGE,
  softShadow,
} from "./room-textures";
import styles from "./RoomView3D.module.css";

export type PlacedPanel = Patch & { surface: Surface };

export type RoomScene = {
  /** Replaces every panel. */
  setPanels: (panels: readonly PlacedPanel[]) => void;
  /** Turns by these angles, in radians, and multiplies the zoom. */
  move: (change: { turn?: number; tilt?: number; zoom?: number }) => void;
  showCeiling: () => void;
  reset: () => void;
  dispose: () => void;
};

const INK = "#14284b";
const INK_SOFT = "#3d5170";
const FELT = "#f0bd4a";
/** How far things stand out from a surface. Panels hide what they cover. */
const OPENING_DEPTH = 0.04;
const PANEL_DEPTH = 0.055;

const FIELD_OF_VIEW = 32;
/** The share of the picture the room may fill. The rest is for the labels. */
const FILL = 0.87;
/** How long a move takes to get most of the way, in milliseconds. */
const EASE = 90;

const shaded = (color: string, light: number) =>
  new Color(color).multiplyScalar(light);

/**
 * Draws the room into `stage`, and its labels as text on top.
 * It draws a frame only when something changes. Throws without WebGL.
 */
export function createRoomScene(stage: HTMLElement, room: Room): RoomScene {
  // A new canvas each time, because a closed one cannot be drawn on again.
  const canvas = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD_OF_VIEW);
  const listening = new AbortController();
  const trash = new Set<{ dispose: () => void }>();
  const keep = <T extends { dispose: () => void }>(item: T) => {
    trash.add(item);
    return item;
  };

  /* Building blocks. Each one is placed on a flat sheet: x across, y up, z out. */

  const paints = new Map<string, MeshBasicMaterial>();
  const paint = (color: Color) => {
    const key = color.getHexString();
    const found = paints.get(key);
    if (found) return found;
    const made = keep(new MeshBasicMaterial({ color }));
    paints.set(key, made);
    return made;
  };

  /** A solid block with its lower left back corner at x, y, z. */
  function block(
    parent: Group,
    [x, y, z]: Vec3,
    [width, height, depth]: Vec3,
    color: string,
    own: <T extends { dispose: () => void }>(item: T) => T = keep,
  ) {
    const side = paint(shaded(color, 0.68));
    const mesh = new Mesh(own(new BoxGeometry(width, height, depth)), [
      side,
      side,
      paint(shaded(color, 0.9)),
      paint(shaded(color, 0.55)),
      paint(new Color(color)),
      side,
    ]);
    mesh.position.set(x + width / 2, y + height / 2, z + depth / 2);
    parent.add(mesh);
  }

  const shadowPaint = keep(
    new MeshBasicMaterial({
      map: keep(softShadow()),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );

  /** A soft shadow around a rectangle, as wide on every side. */
  function shadow(parent: Group, patch: Patch, own = keep) {
    const spread = Math.min(0.14, patch.width / 2, patch.height / 2);
    const stops = (from: number, size: number) => [
      from - spread,
      from + spread,
      from + size - spread,
      from + size + spread,
    ];
    const xs = stops(patch.left, patch.width);
    // Light comes from above, so the shadow falls a little low.
    const ys = stops(patch.bottom - spread * 0.3, patch.height);
    const shares = [0, SHADOW_EDGE, 1 - SHADOW_EDGE, 1];
    const geometry = own(new BufferGeometry());
    const index: number[] = [];
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        const a = row * 4 + column;
        index.push(a, a + 1, a + 5, a, a + 5, a + 4);
      }
    }
    geometry.setIndex(index);
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(ys.flatMap((y) => xs.flatMap((x) => [x, y, 0.004])), 3),
    );
    geometry.setAttribute(
      "uv",
      new Float32BufferAttribute(shares.flatMap((v) => shares.flatMap((u) => [u, v])), 2),
    );
    parent.add(new Mesh(geometry, shadowPaint));
  }

  const linePaint = keep(
    new LineBasicMaterial({ color: INK_SOFT, transparent: true, opacity: 0.55 }),
  );
  function outline(parent: Group, { left, bottom, width, height }: Patch, own = keep) {
    const geometry = own(new BufferGeometry()).setFromPoints([
      new Vector3(left, bottom, 0),
      new Vector3(left + width, bottom, 0),
      new Vector3(left + width, bottom + height, 0),
      new Vector3(left, bottom + height, 0),
    ]);
    parent.add(new LineLoop(geometry, linePaint));
  }

  /** Four strips just inside the edge of an opening. */
  function rim(parent: Group, patch: Patch, size: number, depth: number, color: string) {
    const { left, bottom, width, height } = patch;
    block(parent, [left, bottom, 0], [size, height, depth], color);
    block(parent, [left + width - size, bottom, 0], [size, height, depth], color);
    const inner = width - 2 * size;
    block(parent, [left + size, bottom, 0], [inner, size, depth], color);
    block(parent, [left + size, bottom + height - size, 0], [inner, size, depth], color);
  }

  function drawOpening(parent: Group, opening: Opening) {
    const { kind, left, bottom, width, height } = opening;
    const edge = Math.min(0.07, width / 6, height / 6);
    shadow(parent, opening);
    const inside: Patch = {
      left: left + edge,
      bottom: bottom + edge,
      width: width - 2 * edge,
      height: height - 2 * edge,
    };
    const face = (color: string, depth: number) =>
      block(
        parent,
        [inside.left, inside.bottom, 0],
        [inside.width, inside.height, depth],
        color,
      );
    switch (kind) {
      case "door": {
        rim(parent, opening, edge, OPENING_DEPTH, "#2c3f60");
        face(INK_SOFT, 0.02);
        // A double door gets two leaves.
        const leaves = width > 1.3 ? 2 : 1;
        const leaf = inside.width / leaves;
        for (let i = 0; i < leaves; i++) {
          const x = inside.left + i * leaf;
          if (i > 0) {
            block(
              parent,
              [x - edge / 4, inside.bottom, 0],
              [edge / 2, inside.height, 0.021],
              "#2c3f60",
            );
          }
          for (const [from, size] of [[0.08, 0.36], [0.52, 0.4]]) {
            block(
              parent,
              [x + leaf * 0.16, inside.bottom + from * inside.height, 0.02],
              [leaf * 0.68, size * inside.height, 0.012],
              "#4d6384",
            );
          }
        }
        break;
      }
      case "window": {
        rim(parent, opening, edge, OPENING_DEPTH, "#ffffff");
        face("#a9cdeb", 0.015);
        const bar = edge * 0.7;
        // One pane for every 0.9 m or so, both ways.
        const panes = (size: number) => Math.max(1, Math.round(size / 0.9));
        const columns = panes(width);
        const rows = panes(height);
        for (let i = 1; i < columns; i++) {
          const x = inside.left + (inside.width * i) / columns - bar / 2;
          block(parent, [x, inside.bottom, 0], [bar, inside.height, OPENING_DEPTH * 0.8], "#ffffff");
        }
        for (let i = 1; i < rows; i++) {
          const y = inside.bottom + (inside.height * i) / rows - bar / 2;
          block(parent, [inside.left, y, 0], [inside.width, bar, OPENING_DEPTH * 0.79], "#ffffff");
        }
        break;
      }
      case "whiteboard":
        rim(parent, opening, edge * 0.6, OPENING_DEPTH, "#8797ab");
        block(
          parent,
          [left + edge * 0.6, bottom + edge * 0.6, 0],
          [width - edge * 1.2, height - edge * 1.2, 0.02],
          "#ffffff",
        );
        break;
      case "other":
        block(parent, [left, bottom, 0], [width, height, OPENING_DEPTH], "#5b6f8d");
    }
  }

  /* The six surfaces. */

  /** Thick enough to read as a cut wall, in a closet or a gym. */
  const thickness = Math.min(
    0.3,
    Math.max(0.05, Math.max(room.width, room.length, room.height) * 0.011),
  );
  const light: Record<Surface, number> = {
    front: 1,
    back: 1,
    left: 0.95,
    right: 0.95,
    floor: 0.98,
    ceiling: 0.97,
  };
  const anisotropy = renderer.capabilities.getMaxAnisotropy();

  const sheets = SURFACES.map((surface) => {
    const frame = surfaceFrame(room, surface);
    const { width, height } = frame;
    const place = new Matrix4()
      .makeBasis(
        new Vector3(...frame.across),
        new Vector3(...frame.up),
        new Vector3(...frame.inward),
      )
      .setPosition(...frame.origin);
    const sheet = () => {
      const group = new Group();
      group.matrixAutoUpdate = false;
      group.matrix.copy(place);
      scene.add(group);
      return group;
    };
    /** Shown when the camera sees the inner face. */
    const solid = sheet();
    /** Shown instead when the surface would block the view: outlines only. */
    const ghost = sheet();

    const base = new Mesh(
      keep(new PlaneGeometry(width, height)),
      keep(
        new MeshBasicMaterial({
          color: new Color(1, 1, 1).multiplyScalar(light[surface]),
          map: keep(
            materialTexture(room.surfaces[surface], width, height, anisotropy),
          ),
          aoMap: keep(cornerShade(width, height)),
        }),
      ),
    );
    base.position.set(width / 2, height / 2, 0);
    solid.add(base);
    // The cut edge, outside the room, so the inside keeps its exact size.
    const beyond = surface === "floor" || surface === "ceiling" ? thickness : 0;
    block(
      solid,
      [-thickness, -beyond, -thickness - 0.002],
      [width + 2 * thickness, height + 2 * beyond, thickness],
      INK,
    );
    outline(ghost, { left: 0, bottom: 0, width, height });

    for (const opening of room.openings) {
      if (opening.wall !== surface) continue;
      drawOpening(solid, opening);
      outline(ghost, opening);
    }

    const panels = { solid: new Group(), ghost: new Group() };
    solid.add(panels.solid);
    ghost.add(panels.ghost);
    return { surface, solid, ghost, panels };
  });

  /* Panels */

  const ghostPaint = keep(
    new MeshBasicMaterial({
      color: FELT,
      transparent: true,
      opacity: 0.4,
      side: DoubleSide,
      depthWrite: false,
    }),
  );
  let panelTrash: { dispose: () => void }[] = [];
  const ownPanel = <T extends { dispose: () => void }>(item: T) => {
    panelTrash.push(item);
    return item;
  };

  function setPanels(list: readonly PlacedPanel[]) {
    panelTrash.forEach((item) => item.dispose());
    panelTrash = [];
    for (const { surface, panels } of sheets) {
      panels.solid.clear();
      panels.ghost.clear();
      for (const panel of list) {
        if (panel.surface !== surface) continue;
        const { left, bottom, width, height } = panel;
        shadow(panels.solid, panel, ownPanel);
        block(
          panels.solid,
          [left, bottom, 0],
          [width, height, PANEL_DEPTH],
          FELT,
          ownPanel,
        );
        const fill = new Mesh(ownPanel(new PlaneGeometry(width, height)), ghostPaint);
        fill.position.set(left + width / 2, bottom + height / 2, 0);
        panels.ghost.add(fill);
        outline(panels.ghost, panel, ownPanel);
      }
    }
    requestFrame();
  }

  /* Labels are page text, so they stay sharp and use the page's font. */

  const layer = document.createElement("div");
  layer.className = styles.labels;
  layer.setAttribute("aria-hidden", "true");

  function makeLabel(className: string, name: string, number?: number) {
    const element = document.createElement("span");
    element.className = className;
    if (number !== undefined) {
      const badge = document.createElement("b");
      badge.textContent = String(number);
      element.append(badge);
    }
    const text = document.createElement("span");
    text.textContent = name;
    element.append(text);
    layer.append(element);
    return { element, size: { width: 0, height: 0 }, short: { width: 0, height: 0 } };
  }

  const wallLabels = WALLS.map((wall) => ({
    wall,
    ...makeLabel(
      wall === "front" ? `${styles.wallName} ${styles.front}` : styles.wallName,
      SURFACE_LABELS[wall],
    ),
  }));
  const openingLabels = room.openings.map((opening, i) => ({
    wall: opening.wall,
    // The middle of the upper and lower edges, so that the name hides nothing.
    edges: [opening.bottom + opening.height, opening.bottom].map((height) =>
      surfacePoint(room, opening.wall, opening.left + opening.width / 2, height),
    ),
    corners: [0, opening.width].flatMap((across) =>
      [0, opening.height].map((up) =>
        surfacePoint(room, opening.wall, opening.left + across, opening.bottom + up),
      ),
    ),
    ...makeLabel(styles.openingName, openingName(opening), i + 1),
  }));

  function measureLabels() {
    for (const label of [...wallLabels, ...openingLabels]) {
      const { element } = label;
      element.hidden = false;
      for (const [key, short] of [["size", false], ["short", true]] as const) {
        element.toggleAttribute("data-short", short);
        label[key] = { width: element.offsetWidth, height: element.offsetHeight };
      }
    }
  }

  let width = 0;
  let height = 0;

  /** Puts a label where there is room for it: in full, as a number, or not at all. */
  function placeLabels(visible: ReadonlySet<Surface>, fromBelow: boolean) {
    type Area = { left: number; top: number; right: number; bottom: number };
    const taken: Area[] = [];
    const overlap = (a: Area, b: Area) =>
      a.left < b.right + 2 &&
      a.right > b.left - 2 &&
      a.top < b.bottom + 2 &&
      a.bottom > b.top - 2;
    const project = (point: Vec3) => {
      const { x, y, z } = new Vector3(...point).project(camera);
      return z < 1 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1
        ? { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height }
        : null;
    };
    type Size = { width: number; height: number };
    const tryAt = (x: number, y: number, size: Size, avoid: readonly Area[] = []) => {
      const margin = 4;
      const left = Math.min(
        width - size.width - margin,
        Math.max(margin, x - size.width / 2),
      );
      const top = Math.min(
        height - size.height - margin,
        Math.max(margin, y - size.height / 2),
      );
      const area = {
        left,
        top,
        right: left + size.width,
        bottom: top + size.height,
      };
      if ([...taken, ...avoid].some((other) => overlap(area, other))) return false;
      taken.push(area);
      return area;
    };
    const show = (element: HTMLElement, box: { left: number; top: number } | false) => {
      element.hidden = !box;
      if (box) {
        element.style.transform = `translate(${Math.round(box.left)}px, ${Math.round(box.top)}px)`;
      }
    };

    const nameWall = ({ wall, element, size }: (typeof wallLabels)[number]) => {
      // Beside the edge that is clear of the room: the far edge of a wall in view,
      // or the near edge of one that is out of the way.
      const atTop = visible.has(wall) !== fromBelow;
      const middle = surfaceFrame(room, wall).width / 2;
      const [at, beside] = [middle, middle * 1.01].map((left) =>
        project(surfacePoint(room, wall, left, atTop ? room.height : 0)),
      );
      const slope =
        at && beside ? Math.abs(beside.y - at.y) / Math.abs(beside.x - at.x) : 0;
      // The front wall keeps its name even when it is hidden or seen from its edge.
      const wanted = wall === "front" || (visible.has(wall) && slope < 1.2);
      if (!at || !beside || !wanted) {
        show(element, false);
        return;
      }
      // Further out on a steep edge, so that the name stays clear of the wall.
      const out = 10 + size.height / 2 + (Math.min(1, slope) * size.width) / 2;
      show(element, tryAt(at.x, at.y + (atTop ? -out : out), size));
    };

    const [front, ...others] = wallLabels;
    nameWall(front);
    const areas = openingLabels.map(({ wall, corners }) => {
      const points = visible.has(wall) ? corners.map(project) : [];
      const inView = points.filter((point) => point !== null);
      const xs = inView.map(({ x }) => x);
      const ys = inView.map(({ y }) => y);
      return {
        left: Math.min(...xs),
        top: Math.min(...ys),
        right: Math.max(...xs),
        bottom: Math.max(...ys),
      };
    });
    openingLabels.forEach(({ wall, edges, element, size, short }, i) => {
      const [above, below] = edges.map((edge) =>
        visible.has(wall) ? project(edge) : null,
      );
      const near = ({ width, height }: Size, avoid?: readonly Area[]) =>
        (above &&
          tryAt(above.x, above.y - height / 2 - 4, { width, height }, avoid)) ||
        (below && tryAt(below.x, below.y + height / 2 + 4, { width, height }, avoid));
      const on = () =>
        above && below && tryAt((above.x + below.x) / 2, (above.y + below.y) / 2, short);
      // A name may not hide another opening. A number is small enough to do so.
      const others = areas.filter((_, other) => other !== i);
      const full = near(size, others);
      element.toggleAttribute("data-short", !full);
      show(element, full || near(short, others) || on() || near(short) || false);
    });
    others.forEach(nameWall);
  }

  /* Drawing */

  const start = startView(room);
  let goal: View = start;
  let view: View = start;
  let frame = 0;
  let lastTime: number | null = null;
  const stillness = window.matchMedia("(prefers-reduced-motion: reduce)");

  function draw() {
    if (width === 0 || height === 0) return;
    const slopeY = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    const { eye, target, distance, shift } = cameraFor(
      room,
      view,
      slopeY * camera.aspect * FILL,
      slopeY * FILL,
    );
    const radius = Math.hypot(...target) + thickness * 2;
    camera.position.set(...eye);
    camera.near = Math.max(0.05, (distance - radius) * 0.9);
    camera.far = distance + radius * 1.1;
    camera.setViewOffset(
      width,
      height,
      ((shift[0] / slopeY) * height) / 2,
      ((-shift[1] / slopeY) * height) / 2,
      width,
      height,
    );
    camera.lookAt(...target);
    camera.updateMatrixWorld();

    const visible = new Set(
      SURFACES.filter((surface) => facesInward(room, surface, eye)),
    );
    for (const { surface, solid, ghost } of sheets) {
      solid.visible = visible.has(surface);
      ghost.visible = !solid.visible;
    }
    renderer.render(scene, camera);
    placeLabels(visible, view.tilt < 0);
  }

  function step(time: number) {
    frame = 0;
    const elapsed = lastTime === null ? 16 : Math.min(64, time - lastTime);
    const share = stillness.matches ? 1 : 1 - Math.exp(-elapsed / EASE);
    const toward = (from: number, to: number) =>
      Math.abs(to - from) < 0.0005 ? to : from + (to - from) * share;
    view = {
      turn: toward(view.turn, goal.turn),
      tilt: toward(view.tilt, goal.tilt),
      zoom: toward(view.zoom, goal.zoom),
    };
    draw();
    const arrived =
      view.turn === goal.turn && view.tilt === goal.tilt && view.zoom === goal.zoom;
    lastTime = arrived ? null : time;
    if (!arrived) requestFrame();
  }

  function requestFrame() {
    if (frame === 0) frame = requestAnimationFrame(step);
  }

  function aim(next: View) {
    goal = limitView(next);
    requestFrame();
  }

  const move: RoomScene["move"] = ({ turn = 0, tilt = 0, zoom = 1 }) =>
    aim({ turn: goal.turn + turn, tilt: goal.tilt + tilt, zoom: goal.zoom * zoom });

  /** The same direction by the shortest way, so that a reset never spins. */
  const nearest = (turn: number) => {
    const circle = 2 * Math.PI;
    return turn + Math.round((goal.turn - turn) / circle) * circle;
  };

  /* Mouse and touch. One finger or button turns. Two fingers zoom and turn. */

  const fingers = new Map<number, { x: number; y: number }>();
  const grip = () => {
    const [a, b = a] = [...fingers.values()];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      spread: Math.hypot(a.x - b.x, a.y - b.y),
    };
  };
  const listen = <K extends keyof HTMLElementEventMap>(
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) =>
    canvas.addEventListener(type, handler, {
      ...options,
      signal: listening.signal,
    });

  listen("pointerdown", (event) => {
    if (event.button !== 0 || fingers.size === 2) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
    stage.toggleAttribute("data-turning", true);
  });
  listen("pointermove", (event) => {
    if (!fingers.has(event.pointerId)) return;
    const before = grip();
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = grip();
    // A drag across a square as high as the picture turns the room half way round.
    const perPixel = Math.PI / Math.max(1, height);
    move({
      turn: (before.x - after.x) * perPixel,
      tilt: (after.y - before.y) * perPixel,
      zoom: before.spread > 0 ? after.spread / before.spread : 1,
    });
  });
  const release = (event: PointerEvent) => {
    fingers.delete(event.pointerId);
    if (fingers.size === 0) stage.removeAttribute("data-turning");
  };
  listen("pointerup", release);
  listen("pointercancel", release);
  listen("lostpointercapture", release);
  listen(
    "wheel",
    (event) => {
      // A plain scroll moves the page. Browsers report a trackpad pinch as Ctrl.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      // One notch of a wheel sends far more than one step of a pinch.
      const limited = Math.min(50, Math.max(-50, pixels));
      move({ zoom: Math.exp(-limited * 0.006) });
    },
    { passive: false },
  );
  // Phones drop the picture when the page is in the background for long.
  canvas.addEventListener("webglcontextrestored", requestFrame, {
    signal: listening.signal,
  });

  const sizes = new ResizeObserver(() => {
    width = stage.clientWidth;
    height = stage.clientHeight;
    if (width === 0 || height === 0) return;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    measureLabels();
    // Now, not on the next frame, because a new size clears the picture.
    draw();
  });

  stage.append(canvas, layer);
  sizes.observe(stage);

  return {
    setPanels,
    move,
    showCeiling: () => aim({ turn: goal.turn, tilt: CEILING_TILT, zoom: 1 }),
    reset: () => aim({ ...start, turn: nearest(start.turn) }),
    dispose() {
      cancelAnimationFrame(frame);
      listening.abort();
      sizes.disconnect();
      panelTrash.forEach((item) => item.dispose());
      trash.forEach((item) => item.dispose());
      renderer.dispose();
      // Browsers allow only a few live 3D pictures, so give this one back now.
      renderer.forceContextLoss();
      canvas.remove();
      layer.remove();
      stage.removeAttribute("data-turning");
    },
  };
}
