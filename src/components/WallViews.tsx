import {
  openingName,
  SURFACE_LABELS,
  WALLS,
  wallWidth,
  type Room,
} from "@/room";
import styles from "./RoomTool.module.css";

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

/** The four walls drawn flat and to the same scale, each seen from inside. */
export function WallViews({ room }: { room: Room }) {
  const widest = Math.max(room.width, room.length);
  return (
    <div className={styles.walls}>
      {WALLS.map((wall) => {
        const width = wallWidth(room, wall);
        return (
          <figure key={wall}>
            <div
              className={styles.wall}
              style={{
                width: percent(width, widest),
                aspectRatio: `${width} / ${room.height}`,
              }}
            >
              {room.openings.map(
                (opening, i) =>
                  opening.wall === wall && (
                    <span
                      key={i}
                      className={styles.opening}
                      data-kind={opening.kind}
                      title={openingName(opening)}
                      style={{
                        left: percent(opening.left, width),
                        bottom: percent(opening.bottom, room.height),
                        width: percent(opening.width, width),
                        height: percent(opening.height, room.height),
                      }}
                    >
                      <span>{i + 1}</span>
                    </span>
                  ),
              )}
            </div>
            <figcaption>{SURFACE_LABELS[wall]}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}
