"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  type CSSProperties,
} from "react";
import { LEVEL_SECONDS, type Sounds } from "@/acoustics/impulse-voice";
import type { Player, Side } from "./ListenButton.player";
import styles from "./ListenButton.module.css";

/** The chart's floor, in dB below the loudest moment. */
const FLOOR = -50;
const LINES = [0, -20, -40];
/** How far across the view the sound stays, once the chart has to scroll. */
const FOLLOW_AT = 0.7;

const down = (db: number) => (Math.max(FLOOR, Math.min(0, db)) / FLOOR) * 100;

/** A filled shape, 1 unit wide for each level and 100 units tall. */
function shapeOf(levels: Float32Array) {
  const points = Array.from(levels, (db, i) => `L${i} ${down(db).toFixed(1)}`);
  return `M0 100${points.join("")}L${levels.length - 1} 100Z`;
}

/**
 * How loud each room is over time. Both rooms are drawn to the same scale, so
 * what shows of the bare room behind the treated one is echo.
 */
export function LevelChart({
  levels,
  side,
  player,
}: {
  levels: Sounds["levels"];
  /** The room that is heard, or chosen to be heard next. */
  side: Side;
  /** Set while sound is playing. */
  player: Player | null;
}) {
  const clip = useId();
  const view = useRef<HTMLDivElement>(null);
  const played = useRef<SVGRectElement>(null);
  const now = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLSpanElement>(null);

  const count = levels.bare.length;
  const seconds = count * LEVEL_SECONDS;
  const shapes = useMemo(
    () => ({ bare: shapeOf(levels.bare), treated: shapeOf(levels.treated) }),
    [levels],
  );

  useEffect(() => {
    if (!player) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const box = view.current;
      const position = player.position();
      if (position === null || !box || !now.current) return;
      const at = Math.min(1, position / seconds);
      const width = box.scrollWidth;
      now.current.style.transform = `translateX(${at * width}px)`;
      const level = levels[side][Math.min(count - 1, Math.round(at * count))];
      if (dot.current) dot.current.style.top = `${down(level)}%`;

      const x = at * width - box.scrollLeft;
      if (still) {
        // Turn a page instead of sliding along, and leave the whole curve drawn.
        if (x < 0 || x > box.clientWidth) box.scrollLeft = at * width;
      } else {
        played.current?.setAttribute("width", String(at * count));
        box.scrollLeft = at * width - box.clientWidth * FOLLOW_AT;
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [player, levels, side, count, seconds]);

  // While nothing plays, the whole curve is shown.
  useEffect(() => {
    if (!player) played.current?.setAttribute("width", String(count));
  }, [player, count]);

  return (
    <div className={styles.chart}>
      <div className={styles.levels} aria-hidden="true">
        {LINES.map((db) => (
          <span key={db} style={{ top: `${down(db)}%` }}>
            {db === 0 ? "0 dB" : `−${-db}`}
          </span>
        ))}
      </div>
      <div
        ref={view}
        className={styles.view}
        role="img"
        aria-label="How loud the sound is over time in each room. In the gaps between words, the bare room stays louder for longer."
      >
        <div
          className={styles.plot}
          style={{ "--seconds": seconds } as CSSProperties}
        >
          <div className={styles.area}>
            <svg viewBox={`0 0 ${count} 100`} preserveAspectRatio="none">
              <clipPath id={clip}>
                <rect ref={played} width={count} height="100" />
              </clipPath>
              <g className={styles.ahead}>
                <path d={shapes.bare} className={styles.bareShape} />
                <path d={shapes.treated} className={styles.treatedShape} />
              </g>
              <g clipPath={`url(#${clip})`}>
                <path d={shapes.bare} className={styles.bareShape} />
                <path d={shapes.treated} className={styles.treatedShape} />
              </g>
            </svg>
            {LINES.map((db) => (
              <i key={db} className={styles.line} style={{ top: `${down(db)}%` }} />
            ))}
            <div ref={now} className={styles.now} hidden={!player}>
              <span ref={dot} />
            </div>
          </div>
          <ol className={styles.seconds}>
            {Array.from({ length: Math.floor(seconds) + 1 }, (_, second) => (
              <li key={second} style={{ left: `${(second / seconds) * 100}%` }}>
                {second} s
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
