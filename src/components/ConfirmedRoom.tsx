import { useMemo, useState } from "react";
import { panelsOf, type PlanAttempt, type ScoredAttempt } from "@/layout";
import type { Room } from "@/room";
import { ClapTool } from "./ClapTool";
import { ListenButton, type TreatedRoom } from "./ListenButton";
import { dollars, PlanTool } from "./PlanTool";
import { planOf, usePlanRun } from "./plan-run";
import { RoomSummary } from "./RoomSummary";
import { RoomView3D } from "./RoomView3D";

const lastScored = (attempts: readonly PlanAttempt[]) =>
  attempts.findLast((attempt): attempt is ScoredAttempt => !!attempt.result);

/** The room, its plan, and how it sounds. The same panels are used in all three. */
export function ConfirmedRoom({
  room,
  isSample,
  onReplay,
  replayAtOnce,
}: {
  room: Room;
  isSample: boolean;
  /** Opens the recorded run, which belongs to the sample classroom. */
  onReplay: () => void;
  replayAtOnce: boolean;
}) {
  const { run, start, replay, stop } = usePlanRun(replayAtOnce);
  const [chosen, setChosen] = useState<ScoredAttempt | null>(null);

  const plan = run.state === "done" ? planOf(run) : null;
  // During a run, the room shows each layout as it is scored.
  const shown = chosen ?? plan?.attempt ?? lastScored(run.attempts) ?? null;
  const panels = useMemo(() => (shown ? panelsOf(shown.placements) : []), [shown]);

  const planned = plan?.attempt;
  const byGemini = plan?.by === "gemini";
  const treated = useMemo<TreatedRoom | null>(
    () =>
      planned
        ? {
            name: byGemini ? "With the plan" : "With the simple rule",
            description: `The treated room has the ${planned.placements.length === 1 ? "panel" : `${planned.placements.length} panels`} from the plan above, for ${dollars(planned.cost)}.`,
            panels: panelsOf(planned.placements),
          }
        : null,
    [planned, byGemini],
  );

  return (
    <>
      <RoomView3D room={room} panels={panels} />
      <PlanTool
        run={run}
        shown={shown}
        onShow={setChosen}
        onPlan={(budget) => {
          setChosen(null);
          void start(room, budget);
        }}
        onStop={stop}
        onReplay={() => {
          setChosen(null);
          if (isSample) void replay();
          else onReplay();
        }}
      />
      {treated && <ListenButton room={room} treatment={treated} />}
      <RoomSummary room={room} panels={panels} />
      {/* A clap measures the room it is made in, so a sample room has no clap tool. */}
      {!isSample && <ClapTool room={room} />}
    </>
  );
}
