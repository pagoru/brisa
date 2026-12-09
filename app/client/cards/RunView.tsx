/** A workflow run as GitHub shows it: jobs, their steps and each step's log. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { chevron } from "../icons";
import type { Job, Run, State, Step } from "../workflowRun";

const WORDS = { running: "Running", pass: "Passed", fail: "Failed", skipped: "Passed, with jobs skipped" };
const MARKS: Record<State, string> = { queued: "○", running: "", success: "✓", failure: "✗", skipped: "⊘" };
const STATES = { running: "running", pass: "success", fail: "failure", skipped: "skipped" } as const;

function Mark({ state }: { state: State }) {
  return (
    <span className="run-mark" data-state={state} title={state} aria-label={state}>
      {state === "running" ? <span className="spinner" /> : MARKS[state]}
    </span>
  );
}

export function duration(ms: number) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = Math.floor(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** Counts up while it runs. */
function Time({ item }: { item: Run | Job | Step }) {
  const running = item.state === "running";
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const ms = running && item.started ? Date.now() - item.started : item.ms;
  return <span className="run-time">{ms === undefined ? "" : duration(ms)}</span>;
}

type BarProps = {
  run: Run;
  steps: boolean;
  onSteps: (steps: boolean) => void;
  onStop: () => void;
  onRerun: () => void;
  onRerunFailed: () => void;
  /** Some job failed, so only those can run again. */
  failed: boolean;
};

export function RunBar({ run, steps, onSteps, onStop, onRerun, onRerunFailed, failed }: BarProps) {
  return (
    <div className="run-bar">
      <button aria-pressed={steps} onClick={() => onSteps(true)}>Steps</button>
      <button aria-pressed={!steps} onClick={() => onSteps(false)}>Terminal</button>
      <span className="run-state">
        <Mark state={STATES[run.state]} />
        {WORDS[run.state]}
        <Time item={run} />
      </span>
      {run.state === "running"
        ? <button onClick={onStop}>Stop</button>
        : (
          <>
            {failed && <button onClick={onRerunFailed} title="Run only the jobs that failed">Rerun failed</button>}
            <button onClick={onRerun} title="Run it again here">Rerun</button>
          </>
        )}
    </div>
  );
}

/** Stays at the end of a running step's log, unless scrolled up. */
function Log({ step }: { step: Step }) {
  const box = useRef<HTMLPreElement>(null);
  const end = useRef(true);
  useLayoutEffect(() => {
    if (end.current && step.state === "running") box.current!.scrollTop = box.current!.scrollHeight;
  });
  const onScroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = box.current!;
    end.current = scrollHeight - scrollTop - clientHeight < 20;
  };
  return <pre ref={box} className="run-log" onScroll={onScroll}>{step.lines.join("\n") || "No output"}</pre>;
}

export function RunSteps({ run }: { run: Run }) {
  // What was clicked. The rest opens by itself while running and when it failed.
  const [clicked, setClicked] = useState<Record<string, boolean>>({});
  return (
    <div className="run-steps">
      {run.jobs.map((job, i) => (
        <section key={job.key || `${job.id} ${i}`}>
          <h3>
            <Mark state={job.state} />
            <span className="run-name">{job.name}</span>
            {job.state === "skipped" && !job.steps.length && <span className="run-time">Cannot run on this computer</span>}
            <Time item={job} />
          </h3>
          {job.steps.map((step) => {
            const id = `${job.key} ${step.key}`;
            const started = step.state !== "queued" && step.state !== "skipped";
            const open = started && (clicked[id] ?? (step.state === "running" || step.state === "failure"));
            return (
              <div key={step.key}>
                <button
                  className="run-step"
                  data-state={step.state}
                  disabled={!started}
                  aria-expanded={open}
                  onClick={() => setClicked({ ...clicked, [id]: !open })}
                >
                  <span className="run-chevron">{started && chevron(open)}</span>
                  <Mark state={step.state} />
                  <span className="run-name">{step.name}</span>
                  <Time item={step} />
                </button>
                {open && <Log step={step} />}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
