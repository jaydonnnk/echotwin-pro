import { useMemo, useState } from "react";
import { SURFACES, type Room } from "@/room";
import { surfaceFrame } from "./room-geometry";
import type { PlacedPanel } from "./room-scene";
import { RoomView3D } from "./RoomView3D";
import styles from "./RoomView3D.module.css";

/*
 * A stand-in until step 3b has real panels. To replace it, show
 * `<RoomView3D room={room} panels={...} />` and delete this file and its test.
 */

const FOOT = 0.3048;

/**
 * One 2 x 4 ft panel on each wall, 1 ft from the left corner and 2 ft up, and one
 * on the ceiling, 4 ft from the left wall and 2 ft from the back wall.
 * A surface gets none where it would not fit, or would cover an opening.
 */
export function examplePanels(room: Room): PlacedPanel[] {
  return SURFACES.flatMap((surface) => {
    const spot = {
      left: (surface === "ceiling" ? 4 : 1) * FOOT,
      bottom: 2 * FOOT,
      width: 2 * FOOT,
      height: 4 * FOOT,
    };
    const { width, height } = surfaceFrame(room, surface);
    const fits =
      spot.left + spot.width <= width && spot.bottom + spot.height <= height;
    const covers = room.openings.some(
      (opening) =>
        opening.wall === surface &&
        opening.left < spot.left + spot.width &&
        opening.left + opening.width > spot.left &&
        opening.bottom < spot.bottom + spot.height &&
        opening.bottom + opening.height > spot.bottom,
    );
    return surface === "floor" || !fits || covers ? [] : [{ surface, ...spot }];
  });
}

export function RoomView3DExample({ room }: { room: Room }) {
  const [shown, setShown] = useState(false);
  const panels = useMemo(() => (shown ? examplePanels(room) : []), [room, shown]);
  return (
    <>
      <RoomView3D room={room} panels={panels} />
      <label className={styles.switch}>
        <input
          type="checkbox"
          role="switch"
          checked={shown}
          onChange={(event) => setShown(event.target.checked)}
        />
        Show example panels
      </label>
      {shown && (
        <p className={styles.hint}>
          These only show how panels will look. They are not a plan for your
          room. Each is 2 x 4 ft. On a wall, it starts 1 ft from the left corner
          and 2 ft above the floor. On the ceiling, it starts 4 ft from the left
          wall and 2 ft from the back wall. A wall with no free space there gets
          none.
        </p>
      )}
    </>
  );
}
