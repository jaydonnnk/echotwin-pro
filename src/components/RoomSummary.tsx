import type { Panel } from "@/acoustics/simulate";
import { MATERIAL_LABELS, SURFACE_LABELS, SURFACES, type Room } from "@/room";
import { formFromRoom } from "./room-form";
import styles from "./RoomTool.module.css";
import { WallViews } from "./WallViews";

export function RoomSummary({
  room,
  panels,
}: {
  room: Room;
  panels: readonly Panel[];
}) {
  const { width, length, height } = formFromRoom(room);
  const count = room.openings.length;
  return (
    <section className={styles.summary}>
      <h3 className={styles.title}>Your room</h3>
      <p className={styles.size}>
        {width} x {length} x {height} ft
      </p>
      <dl className={styles.materials}>
        {SURFACES.map((surface) => (
          <div key={surface}>
            <dt>{SURFACE_LABELS[surface]}</dt>
            <dd>{MATERIAL_LABELS[room.surfaces[surface]]}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.help}>
        {count === 0
          ? "No areas to keep clear."
          : `${count} ${count === 1 ? "area" : "areas"} to keep clear.`}
      </p>
      <WallViews room={room} panels={panels} />
    </section>
  );
}
