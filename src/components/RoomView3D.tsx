import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { openingName, SURFACE_LABELS, WALLS, type Room } from "@/room";
import type { PlacedPanel, RoomScene } from "./room-scene";
import styles from "./RoomView3D.module.css";

const TURN = Math.PI / 4;
const KEY_TURN = Math.PI / 24;
const ZOOM = 1.3;
const NO_PANELS: readonly PlacedPanel[] = [];

/** What the picture shows, in words, for people who cannot see it. */
function describe(room: Room, panels: readonly PlacedPanel[]) {
  const walls = WALLS.map((wall) => {
    const names = room.openings
      .filter((opening) => opening.wall === wall)
      .map(openingName);
    return `${SURFACE_LABELS[wall]}: ${names.join(", ") || "nothing"}.`;
  });
  const count = panels.length;
  return [
    "The room in 3D.",
    ...walls,
    count > 0 ? `${count} ${count === 1 ? "panel" : "panels"}.` : "",
  ]
    .join(" ")
    .trim();
}

/**
 * The room to scale in 3D, with its openings and any treatment panels.
 * Three.js loads only when this is first shown. If that fails, or the browser has
 * no WebGL, this shows a note that points to the flat drawing on the same screen.
 */
export function RoomView3D({
  room,
  panels = NO_PANELS,
  children,
}: {
  room: Room;
  panels?: readonly PlacedPanel[];
  /** More controls, left out when there is no 3D picture to control. */
  children?: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<RoomScene | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current: RoomScene | null = null;
    let closed = false;
    import("./room-scene")
      .then(({ createRoomScene }) => {
        if (closed || !stage.current) return;
        current = createRoomScene(stage.current, room);
        setScene(current);
      })
      .catch(() => {
        if (!closed) setFailed(true);
      });
    return () => {
      closed = true;
      current?.dispose();
      setScene(null);
    };
  }, [room]);

  useEffect(() => scene?.setPanels(panels), [scene, panels]);

  if (failed) {
    return (
      <p className={styles.note}>
        This browser cannot show the room in 3D. The flat drawing below shows
        the same walls.
      </p>
    );
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!scene || event.ctrlKey || event.metaKey || event.altKey) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => scene.move({ turn: KEY_TURN }),
      ArrowRight: () => scene.move({ turn: -KEY_TURN }),
      ArrowUp: () => scene.move({ tilt: KEY_TURN }),
      ArrowDown: () => scene.move({ tilt: -KEY_TURN }),
      "+": () => scene.move({ zoom: ZOOM }),
      "=": () => scene.move({ zoom: ZOOM }),
      "-": () => scene.move({ zoom: 1 / ZOOM }),
      "0": scene.reset,
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  const button = (label: string, icon: string, act: (scene: RoomScene) => void) => (
    <button
      type="button"
      className={styles.icon}
      aria-label={label}
      title={label}
      disabled={!scene}
      onClick={() => scene && act(scene)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={icon} />
      </svg>
    </button>
  );

  return (
    <div className={styles.view}>
      <div
        ref={stage}
        className={styles.stage}
        role="application"
        aria-roledescription="3D view"
        aria-label={`${describe(room, panels)} Arrow keys turn the view, plus and minus zoom, and 0 resets it.`}
        aria-busy={!scene}
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        {!scene && <p className={styles.loading}>Loading the 3D view</p>}
      </div>
      {room.openings.length > 0 && (
        // Where names do not fit, the picture shows numbers only. These say what
        // they are, and the flat drawing uses the same numbers.
        <ol className={styles.key} aria-hidden="true">
          {room.openings.map((opening, i) => (
            <li key={i}>
              <b>{i + 1}</b> {openingName(opening)}
            </li>
          ))}
        </ol>
      )}
      <div className={styles.controls}>
        {button("Turn left", "M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H9", (s) =>
          s.move({ turn: TURN }),
        )}
        {button("Turn right", "M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h5", (s) =>
          s.move({ turn: -TURN }),
        )}
        {button("Zoom in", "M12 5v14M5 12h14", (s) => s.move({ zoom: ZOOM }))}
        {button("Zoom out", "M5 12h14", (s) => s.move({ zoom: 1 / ZOOM }))}
        <button
          type="button"
          className={styles.text}
          disabled={!scene}
          onClick={() => scene?.showCeiling()}
        >
          See the ceiling
        </button>
        <button
          type="button"
          className={styles.text}
          disabled={!scene}
          onClick={() => scene?.reset()}
        >
          Reset view
        </button>
      </div>
      <p className={styles.hint}>
        <span className={styles.mouse}>
          Drag to turn. Hold Ctrl or Cmd and scroll to zoom.
        </span>
        <span className={styles.touch}>
          Drag sideways to turn. Pinch to zoom.
        </span>{" "}
        Walls in the way are shown as outlines.
      </p>
      {children}
    </div>
  );
}
