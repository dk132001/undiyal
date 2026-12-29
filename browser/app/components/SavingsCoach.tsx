import { useState, useEffect } from "react";
import { Target } from "lucide-react";
import { formatINR as money, type InsightsData } from "./types";

type Goal = { name: string; target: number; saved: number };
type Goals = { goals?: Record<string, Goal> };
type Requester = <T>(path: string, body?: BodyInit) => Promise<T>;

function plan(data: InsightsData, pct: number) {
  return (data.opportunities || []).slice(0, 3).map((c) => ({
    ...c,
    cut: Math.floor((c.paise * pct) / 100),
  }));
}

export function SavingsCoach({
  api,
  data,
  scope,
  account,
  pct,
  rate,
}: {
  api: Requester;
  data: InsightsData;
  scope: string;
  account: string;
  pct: number;
  rate: (pct: number) => void;
}) {
  const [goal, setGoal] = useState<Goal>();
  const [edit, editing] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");

  useEffect(() => {
    let active = true;
    api<Goals>("goals")
      .then((b) => {
        if (active) setGoal(b.goals?.[scope]);
      })
      .catch(() => fail("Could not load your goal."));
    return () => {
      active = false;
    };
  }, [scope]);

  async function run(fn: () => Promise<void>) {
    fail("");
    wait(true);
    try {
      await fn();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Please try again");
    } finally {
      wait(false);
    }
  }

  const choices = plan(data, pct);
  const potential = choices.reduce((n, c) => n + c.cut, 0);
  const left = goal ? Math.max(0, goal.target - goal.saved) : 0;

  return (
    <section className="bento-card savingsCoach" aria-label="Savings goal and opportunities">
      <div className="goalBox">
        <div className="coachHead">
          <strong>
            <Target size={17} /> Savings goal
          </strong>
          <small>{account}</small>
        </div>
        {goal && !edit ? (
          <>
            <h3>{goal.name}</h3>
            <div>
              <strong>{money(goal.saved)}</strong> of {money(goal.target)}
            </div>
            <progress max={goal.target} value={Math.min(goal.saved, goal.target)} />
            <p>
              {left ? money(left) + " remaining" : "Goal reached"} · Manually recorded
            </p>
            <button className="btn-ghost" onClick={() => editing(true)}>
              Update progress
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void run(async () => {
                const g = {
                  name: String(f.get("name")),
                  target: Math.round(Number(f.get("target")) * 100),
                  saved: Math.round(Number(f.get("saved")) * 100),
                };
                const b = await api<Goals>(
                  "goals",
                  JSON.stringify({ scope, goal: g }),
                );
                setGoal(b.goals?.[scope]);
                editing(false);
              });
            }}
          >
            <label>
              Goal name
              <input
                required
                name="name"
                maxLength={60}
                defaultValue={goal?.name}
                placeholder="Emergency fund"
              />
            </label>
            <div className="coachHead">
              {[
                ["target", "Target (₹)"],
                ["saved", "Saved so far (₹)"],
              ].map(([k, l]) => (
                <label key={k}>
                  {l}
                  <input
                    required
                    type="number"
                    step=".01"
                    min={k === "target" ? ".01" : "0"}
                    name={k}
                    defaultValue={
                      goal
                        ? goal[k as "target" | "saved"] / 100
                        : k === "saved"
                          ? 0
                          : undefined
                    }
                  />
                </label>
              ))}
            </div>
            <button disabled={busy}>Save goal</button>{" "}
            {goal && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => editing(false)}
              >
                Cancel
              </button>
            )}
          </form>
        )}
      </div>
      <div>
        <div className="coachHead">
          <strong>Compare a percentage cut</strong>
          <select
            aria-label="Reduction"
            value={pct}
            onChange={(e) => rate(Number(e.target.value))}
          >
            {[5, 10, 15, 20].map((v) => (
              <option key={v} value={v}>
                {v}% less
              </option>
            ))}
          </select>
        </div>
        {choices.length ? (
          <>
            <h3>{money(potential)} potential savings</h3>
            {choices.map((c) => (
              <div className="coachHead" key={c.category}>
                <span>
                  {c.category} · {money(c.paise)}
                </span>
                <strong>{money(c.cut)}</strong>
              </div>
            ))}
            <p>
              Separate scenario. Don’t add this to the weekly challenge. Large outliers are
              excluded.{" "}
              {goal && left > 0
                ? "This would cover " +
                  Math.min(100, Math.floor((potential * 100) / left)) +
                  "% of your remaining goal."
                : ""}
            </p>
          </>
        ) : (
          <p>No repeated flexible spending qualifies yet. One-off purchases are excluded.</p>
        )}
        {data.uncategorizedCount > 0 && (
          <p>
            {data.uncategorizedCount} payments need review. Categories with pending
            corrections are excluded from this estimate.
          </p>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
