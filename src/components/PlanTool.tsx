import { useId, useState, type FormEvent } from "react";
import { CHECKED, SMALL_ORDER, treatment } from "@/catalog";
import {
  bestOf,
  MAX_BUDGET,
  MIN_BUDGET,
  orderFor,
  reachesTarget,
  TARGET_SECONDS,
  type PlanAttempt,
  type ScoredAttempt,
} from "@/layout";
import { SURFACE_LABELS, SURFACES } from "@/room";
import styles from "./PlanTool.module.css";
import { NO_GEMINI, planOf, REPLAY_SPEED, type PlanRun } from "./plan-run";
import shared from "./RoomTool.module.css";

const DEFAULT_BUDGET = "3000";

export const dollars = (amount: number) =>
  amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
/** Two decimals, because 0.61 s misses the target and must not show as 0.6 s. */
export const seconds = (value: number) => `${value.toFixed(2)} s`;
/** Dates are saved as 2027-01-02. They are read as UTC, so no time zone moves them. */
export const dayOf = (date: string) =>
  new Date(date).toLocaleDateString("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  });
const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

function budgetFrom(text: string): number | null {
  const amount = Number(text.replace(/[$,\s]/g, ""));
  return text.trim() !== "" && amount >= MIN_BUDGET && amount <= MAX_BUDGET
    ? Math.round(amount)
    : null;
}

function BudgetForm({
  running,
  isFirst,
  onPlan,
  onStop,
}: {
  running: boolean;
  isFirst: boolean;
  onPlan: (budget: number) => void;
  onStop: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(DEFAULT_BUDGET);
  const [wrong, setWrong] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const budget = budgetFrom(text);
    setWrong(budget === null);
    if (budget !== null) onPlan(budget);
  }

  return (
    <form className={styles.budget} onSubmit={submit} noValidate>
      <div className={shared.field}>
        <label htmlFor={id}>Budget in US dollars</label>
        <span className={styles.money}>
          <span aria-hidden="true">$</span>
          <input
            id={id}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={text}
            disabled={running}
            aria-invalid={wrong}
            aria-describedby={wrong ? `${id}-error` : undefined}
            onChange={(event) => setText(event.target.value)}
          />
        </span>
      </div>
      {running ? (
        <button type="button" className={shared.secondary} onClick={onStop}>
          Stop planning
        </button>
      ) : (
        <button type="submit" className={isFirst ? shared.primary : shared.secondary}>
          {isFirst ? "Plan my room" : "Plan again"}
        </button>
      )}
      {wrong && (
        <p id={`${id}-error`} className={`${shared.fieldError} ${styles.wrong}`}>
          Enter an amount from {dollars(MIN_BUDGET)} to {dollars(MAX_BUDGET)}.
        </p>
      )}
    </form>
  );
}

/** One layout: how long its echo lasts against the target, or why it was refused. */
function AttemptRow({
  attempt,
  number,
  longest,
  isBest,
  isShown,
  onShow,
}: {
  attempt: PlanAttempt;
  number: number;
  longest: number;
  isBest: boolean;
  isShown: boolean;
  onShow: () => void;
}) {
  const { idea, result, problems, cost } = attempt;
  return (
    <li className={styles.attempt} data-refused={!result || undefined}>
      <p className={styles.idea}>
        <b>{number}</b> {idea}
      </p>
      {result ? (
        <div className={styles.scored}>
          <Bar value={result.reverbTime} longest={longest} isBest={isBest} />
          <p>
            <b>{seconds(result.reverbTime)}</b>, {dollars(cost)}
            {isBest && <span className={styles.best}>Best</span>}
          </p>
          <button
            type="button"
            className={shared.link}
            aria-pressed={isShown}
            aria-label={`Show layout ${number} in the room`}
            onClick={onShow}
          >
            {isShown ? "Shown" : "Show in 3D"}
          </button>
        </div>
      ) : (
        <p className={styles.refused}>
          Refused. {problems.map(({ message }) => message).join(" ")}
        </p>
      )}
    </li>
  );
}

function Bar({
  value,
  longest,
  isBest,
}: {
  value: number;
  longest: number;
  isBest: boolean;
}) {
  const percent = (amount: number) => `${Math.min(100, (amount / longest) * 100)}%`;
  return (
    <div className={styles.bar} aria-hidden="true">
      <span
        className={styles.fill}
        data-best={isBest || undefined}
        style={{ width: percent(value) }}
      />
      <span className={styles.goal} style={{ left: percent(TARGET_SECONDS) }} />
    </div>
  );
}

function ShoppingList({ plan }: { plan: ScoredAttempt }) {
  const { lines, fee, total } = orderFor(plan.placements);
  const isShippingExtra = lines.some(
    (line) => treatment(line.treatment).shipping === "extra",
  );
  return (
    <>
      <h4 className={styles.small}>What to buy</h4>
      <ul className={styles.order}>
        {lines.map(({ treatment: id, panels, packs, cost }) => {
          const item = treatment(id);
          const spare = packs * item.pack - panels;
          const used = plan.placements.filter(
            (placement) => placement.treatment === id,
          );
          const places = SURFACES.flatMap((surface) => {
            const count = used.filter((panel) => panel.surface === surface).length;
            return count > 0
              ? [{ count, text: `on the ${SURFACE_LABELS[surface].toLowerCase()}` }]
              : [];
          });
          const where =
            places.length === 1
              ? ` ${places[0].text}`
              : `: ${places.map(({ count, text }) => `${count} ${text}`).join(", ")}`;
          const onCeiling = used.filter((panel) => panel.surface === "ceiling");
          const notes = [
            ...(onCeiling.length < used.length ? [item.fixingsNote.wall] : []),
            ...(onCeiling.length > 0 ? [item.fixingsNote.ceiling] : []),
          ];
          return (
            <li key={id}>
              <p className={styles.item}>
                <a href={item.source}>{item.name}</a>
                <b>{dollars(cost)}</b>
              </p>
              <p>
                {plural(panels, "panel")}
                {where}.
                {item.pack > 1 &&
                  ` Sold by ${item.seller} in packs of ${item.pack}, so buy ${plural(packs, "pack")}${spare > 0 ? ` and keep ${spare} spare` : ""}.`}
              </p>
              <p className={styles.fine}>
                {[...new Set(notes)].join(" ")} Fire rating: {item.fireRating}.
              </p>
            </li>
          );
        })}
        {fee > 0 && (
          <li>
            <p className={styles.item}>
              <a href={SMALL_ORDER.source}>{SMALL_ORDER.seller} small order fee</a>
              <b>{dollars(fee)}</b>
            </p>
          </li>
        )}
        <li>
          <p className={styles.item}>
            <b>Total</b>
            <b>{dollars(total)}</b>
          </p>
          <p className={styles.fine}>
            Prices and absorption values are from the linked pages, read on{" "}
            {dayOf(CHECKED)}. Sales tax{isShippingExtra && ", some shipping,"} and
            installation are not included.
          </p>
        </li>
      </ul>
    </>
  );
}

/** People do not notice a smaller change in reverb time. 5% is the figure usually quoted. */
const NOTICEABLE = 0.05;

/** Gemini's plan against the simple rule's, even if Gemini's is no better. */
export function comparison(plan: ScoredAttempt, rule: ScoredAttempt) {
  const isCheaper = plan.cost < rule.cost;
  const gap = plan.result.reverbTime - rule.result.reverbTime;
  const cost =
    plan.cost === rule.cost
      ? "costs the same"
      : `costs ${dollars(Math.max(1, Math.round(Math.abs(plan.cost - rule.cost))))} ${isCheaper ? "less" : "more"}`;
  const echo =
    Math.abs(gap) < NOTICEABLE * rule.result.reverbTime ? "about the same echo" : gap < 0 ? "less echo" : "more echo";
  return `Gemini's plan ${cost} and has ${echo}.`;
}

/** Says how the plan compares with the target, and with the simple rule. */
function verdict(run: PlanRun, plan: ScoredAttempt, by: "gemini" | "rule") {
  const { baseline, costToTarget, budget } = run;
  const reached = reachesTarget(plan.result);
  const sentences: string[] = [];
  if (!reached) {
    sentences.push(
      `This plan does not reach the ${TARGET_SECONDS} s target.`,
      costToTarget === null
        ? "In this room, the simple rule cannot reach it at any budget."
        : costToTarget > budget
          ? `The simple rule needs about ${dollars(Math.ceil(costToTarget / 100) * 100)} to reach it, so this budget is probably too small.`
          : `The simple rule can reach it for ${dollars(costToTarget)}.`,
    );
  }
  if (by === "gemini" && baseline) {
    sentences.push(
      `For comparison, a simple rule with no AI gets ${seconds(baseline.result.reverbTime)} for ${dollars(baseline.cost)}. ${comparison(plan, baseline)}`,
    );
  }
  return sentences.join(" ");
}

function endingNote({ ending, attempts, state, recorded }: PlanRun) {
  if (state !== "done" || !bestOf(attempts) || recorded) return null;
  if (ending === "out-of-time") {
    return "Planning stops after 2 minutes. This is the best layout Gemini had by then.";
  }
  return ending === "finished"
    ? null
    : "Planning ended early. This is the best layout Gemini had by then.";
}

function Result({ run }: { run: PlanRun }) {
  const plan = planOf(run);
  if (!plan || !run.bare) return null;
  const { attempt, by } = plan;
  const note = endingNote(run);
  return (
    <section className={styles.result}>
      <h3 className={styles.title}>
        {by === "gemini" ? "Your plan" : "A plan from the simple rule"}
      </h3>
      {by === "rule" && (
        <p className={shared.help}>
          This plan was not made by Gemini. It puts one kind of panel on the
          largest free wall first.
        </p>
      )}
      <p className={styles.headline}>
        {seconds(attempt.result.reverbTime)}{" "}
        <span>for {dollars(attempt.cost)}</span>
      </p>
      <p className={shared.help}>
        Modeled reverb vs {TARGET_SECONDS} s target. The bare room is{" "}
        {seconds(run.bare.reverbTime)}. The modeled speech index (STI) goes from{" "}
        {run.bare.sti.toFixed(2)} to {attempt.result.sti.toFixed(2)}, where 1 is
        perfect, if there is no background noise.
      </p>
      <p className={shared.help}>{verdict(run, attempt, by)}</p>
      {note && <p className={shared.help}>{note}</p>}
      <ShoppingList plan={attempt} />
      <p className={styles.fire}>
        Use fire-rated products and check local fire rules. Ask someone qualified
        to fix panels to walls and ceilings.
      </p>
    </section>
  );
}

/** Takes the budget, shows each layout as Gemini tries it, and then the plan. */
export function PlanTool({
  run,
  shown,
  onShow,
  onPlan,
  onStop,
  onReplay,
}: {
  run: PlanRun;
  /** The attempt in the 3D view. */
  shown: PlanAttempt | null;
  onShow: (attempt: ScoredAttempt) => void;
  onPlan: (budget: number) => void;
  onStop: () => void;
  onReplay: () => void;
}) {
  const { state, attempts, bare, recorded, turn } = run;
  const best = bestOf(attempts);
  const longest = bare?.reverbTime ?? 1;
  const failed =
    run.problem ??
    (run.ending === "unavailable" && !best
      ? NO_GEMINI
      : state === "done" && !best && run.ending !== null
        ? "Gemini found no layout that fits this room and budget. Try a higher budget."
        : null);

  return (
    <section className={styles.plan}>
      <h3 className={styles.title}>Plan the treatment</h3>
      <p className={shared.help}>
        Gemini tries different panels in different places. Code checks each layout
        against your budget and the areas to keep clear, and a simulator scores it.
        This takes about 2 minutes.
      </p>
      <BudgetForm
        running={state === "running"}
        isFirst={state === "idle"}
        onPlan={onPlan}
        onStop={onStop}
      />

      {recorded && (
        <p className={styles.recorded}>
          <b>Recorded run.</b> This is a real run from {dayOf(recorded)}, with a{" "}
          {dollars(run.budget)} budget, played {REPLAY_SPEED} times faster. Gemini
          is not being called now.
        </p>
      )}
      {state !== "idle" && bare && (
        <>
          <div className={styles.scale}>
            <p>
              Bare room: <b>{seconds(bare.reverbTime)}</b> modeled reverb
            </p>
            <p className={styles.goalKey}>{TARGET_SECONDS} s target</p>
          </div>
          <ol className={styles.attempts}>
            {attempts.map((attempt, i) => (
              <AttemptRow
                key={i}
                attempt={attempt}
                number={i + 1}
                longest={longest}
                isBest={attempt === best}
                isShown={attempt === shown}
                onShow={() => attempt.result && onShow(attempt)}
              />
            ))}
          </ol>
        </>
      )}
      <p className={shared.status} role="status">
        {state === "running"
          ? attempts.length === 0
            ? "Gemini is working out its first layouts. This can take a minute or more."
            : `Gemini is improving its layouts, round ${turn}.`
          : state === "done" && best
            ? `Planning is done. ${plural(attempts.length, "layout")} tried.`
            : ""}
      </p>
      {failed && (
        <div className={shared.problem} role="alert">
          <p>{failed}</p>
          {!recorded && (
            <button type="button" className={shared.link} onClick={onReplay}>
              See a recorded run in a sample classroom
            </button>
          )}
        </div>
      )}
      {state === "done" && <Result run={run} />}
    </section>
  );
}
