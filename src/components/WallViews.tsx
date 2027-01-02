import type { Panel } from "@/acoustics/simulate";
import { surfaceSize } from "@/layout";
import { openingName, SURFACE_LABELS, WALLS, type Room } from "@/room";
import styles from "./RoomTool.module.css";

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

const NO_PANELS: readonly Panel[] = [];

/**
 * The walls drawn flat and to the same scale, each seen from inside. The ceiling
 * is drawn too if it has panels, as a floor plan with the front wall at the top.
 */
export function WallViews({
  room,
  panels = NO_PANELS,
}: {
  room: Room;
  panels?: readonly Panel[];
}) {
  const widest = Math.max(room.width, room.length);
  const hasCeiling = panels.some(({ surface }) => surface === "ceiling");
  const surfaces = [...WALLS, ...(hasCeiling ? (["ceiling"] as const) : [])];
  return (
    <div className={styles.walls}>
      {surfaces.map((surface) => {
        const { width, height } = surfaceSize(room, surface);
        const place = (rect: Pick<Panel, "left" | "bottom" | "width" | "height">) => ({
          left: percent(rect.left, width),
          bottom: percent(rect.bottom, height),
          width: percent(rect.width, width),
          height: percent(rect.height, height),
        });
        return (
          <figure key={surface}>
            <div
              className={styles.wall}
              style={{
                width: percent(width, widest),
                aspectRatio: `${width} / ${height}`,
              }}
            >
              {room.openings.map(
                (opening, i) =>
                  opening.wall === surface && (
                    <span
                      key={i}
                      className={styles.opening}
                      data-kind={opening.kind}
                      title={openingName(opening)}
                      style={place(opening)}
                    >
                      <span>{i + 1}</span>
                    </span>
                  ),
              )}
              {panels.map(
                (panel, i) =>
                  panel.surface === surface && (
                    <span key={i} className={styles.panel} style={place(panel)} />
                  ),
              )}
            </div>
            <figcaption>
              {surface === "ceiling"
                ? "Ceiling, with the front wall at the top"
                : SURFACE_LABELS[surface]}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}
