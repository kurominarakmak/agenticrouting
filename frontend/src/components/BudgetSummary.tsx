import type { Runtime } from "../api";
import { Panel } from "./System";

interface Props {
  runtimes?: Runtime[];
}
export function BudgetSummary({ runtimes }: Props) {
  const budget = runtimes?.find(
    (runtime) => runtime.execution_budget,
  )?.execution_budget;
  return (
    <Panel
      icon="timer"
      title="Workspace execution budget"
      description="Owner-configured native calls, not subscription quota."
    >
      {budget?.limit === 0 && (
        <p role="status">
          Native calls are off. Set a positive <code>native_call_budget</code>{" "}
          in the service configuration and restart.
        </p>
      )}
      {budget ? (
        <dl className="budget-metrics">
          {(
            [
              ["Used", budget.used],
              ["Remaining", budget.remaining],
              ["Limit", budget.limit],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {value} <span>{value === 1 ? "call" : "calls"}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="subtle" role="status">
          {runtimes
            ? "The service did not report an execution budget."
            : "Checking execution budget…"}
        </p>
      )}
    </Panel>
  );
}
