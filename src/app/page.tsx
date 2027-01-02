import type { CSSProperties } from "react";
import { RoomTool } from "@/components/RoomTool";
import styles from "./page.module.css";

const SENTENCE = "Open your books to page nine.";

/** Ghost copies of the sentence. Offsets and fades are illustrative, not simulated. */
const ECHOES = [1, 2, 3, 4, 5].map((n) => ({
  n,
  style: {
    transform: `translateX(${n * 0.42}em)`,
    opacity: 0.62 * 0.74 ** n,
  } satisfies CSSProperties,
}));

const STEPS = [
  "Upload 3 to 6 photos of the room, with no people in them.",
  "Check the size and wall materials that Gemini proposes, and correct anything it got wrong.",
  "Set a budget.",
  "Watch Gemini try treatment layouts while a physics simulator scores each one.",
  "Listen to the same voice in the room before and after.",
];

export default function Home() {
  return (
    <main className={styles.page}>
      <p className={styles.name}>EchoTwin Pro</p>

      <h1 className={styles.headline}>
        Hear your room fixed before you spend a dollar
      </h1>
      <p className={styles.intro}>
        EchoTwin Pro will turn photos of an echoey room into a treatment plan
        that fits your budget. It is for teachers, small schools, and community
        spaces where speech is hard to follow.
      </p>

      <RoomTool />

      <figure className={styles.rooms}>
        <div className={`${styles.room} ${styles.bare}`}>
          <p>In an echoey room</p>
          <p className={styles.speech}>
            {SENTENCE}
            {ECHOES.map(({ n, style }) => (
              <span
                key={n}
                className={styles.echo}
                style={style}
                aria-hidden="true"
              >
                {SENTENCE}
              </span>
            ))}
          </p>
        </div>
        <div className={`${styles.room} ${styles.treated}`}>
          <p>In a treated room</p>
          <p className={styles.speech}>{SENTENCE}</p>
        </div>
        <figcaption>An illustration, not a simulation result.</figcaption>
      </figure>

      <section className={styles.section}>
        <h2 className={styles.heading}>How it will work</h2>
        <ol className={styles.steps}>
          {STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Still being built</h2>
        <p className={styles.note}>
          Today you can upload photos, confirm your room, turn it in 3D, and
          check its modeled reverb with a few claps. Treatment plans come next.
          We are building EchoTwin Pro in January 2027 for the Build the future
          with the Gemini API hackathon, and you can{" "}
          <a href="https://github.com/jaydonnnk/echotwin-pro">
            follow the code on GitHub
          </a>
          .
        </p>
        <p className={styles.note}>
          Results will show modeled reverb vs 0.6 s target. They are estimates
          to help you plan, and we will check one against a real room.
        </p>
      </section>
    </main>
  );
}
