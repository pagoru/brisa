/** Whether inline completion works: Ollama, its model, and what it has suggested. Only while the setting is on. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { aiStatus, completeAi, type AiStatus } from "@brisa/parts/backend";
import { baseName, showSettings, useProject } from "@brisa/parts/project";
import { update, useSettings } from "@brisa/parts/settings/store";
import { isTyping } from "@brisa/parts/typing";
import { begin, clearSuggestions, duration, suggestions, summary, watchSuggestions, type Outcome } from "@brisa/parts/ai/activity";
import { worthShowing } from "@brisa/parts/ai/ghost";
import { inlineCode } from "@brisa/parts/inlineCode";
import "./ai.css";

/** How often Ollama is asked how it is while the card is in sight. */
const EVERY = 5000;
const OUTCOMES: Record<Outcome, string> = {
  waiting: "Asking…",
  shown: "On screen",
  accepted: "Accepted",
  ignored: "Not used",
  empty: "Nothing to add",
  cancelled: "Canceled by typing",
  failed: "Failed",
};
/** Code with one evident answer, to see that the model works without opening a file. */
const TEST = { path: "Test", prefix: "function add(a, b) {\n  return ", suffix: "\n}\n" };

export function AiCard({ api }: IDockviewPanelProps) {
  const { openFile } = useProject();
  const { values } = useSettings();
  const on = values["ai.completion.enabled"];
  const endpoint = values["ai.completion.endpoint"];
  const model = values["ai.completion.model"];
  const keep = values["ai.completion.keepLoaded"];
  const length = values["ai.completion.length"];
  const [visible, setVisible] = useState(api.isVisible);
  const [status, setStatus] = useState<AiStatus | { problem: string }>();
  const [asked, again] = useReducer((n: number) => n + 1, 0);
  const [testing, setTesting] = useState(false);
  const closing = useRef(false);
  const list = useSyncExternalStore(watchSuggestions, suggestions);

  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);
  useEffect(() => {
    // After the render, as it takes this component away. Also when a saved layout brings it back.
    if (on || closing.current) return;
    closing.current = true;
    setTimeout(() => api.close());
  }, [on]);

  useEffect(() => {
    if (!visible || !on) return;
    let current = true;
    let timer = 0;
    const look = async () => {
      if (!isTyping()) {
        const now = await aiStatus(endpoint, model).catch((e) => ({ problem: String(e) }));
        if (!current) return;
        setStatus(now);
      }
      timer = window.setTimeout(look, EVERY);
    };
    void look();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [visible, on, endpoint, model, asked]);

  if (!on) return null;

  const test = async () => {
    setTesting(true);
    const followed = begin(TEST.path, model);
    try {
      const answer = await completeAi("test", endpoint, model, TEST.prefix, TEST.suffix, length);
      if (answer === null) followed.cancelled();
      else {
        const text = worthShowing(answer, TEST);
        followed.answered(text);
        if (text) followed.used(false);
      }
    } catch (error) {
      followed.failed(error);
    }
    setTesting(false);
    again();
  };

  const up = status && "version" in status ? status : undefined;
  const [mood, headline] = !status ? ["busy", "Asking Ollama…"]
    : !up ? ["bad", "Ollama does not answer"]
    : !up.installed ? ["bad", "The model is missing"]
    : list[0]?.outcome === "waiting" ? ["busy", "Writing a suggestion…"]
    : ["good", "Ready"];
  const sums = summary(list);
  const last = list.find((s) => s.text);
  return (
    <div className="ai">
      <header>
        <span className={`ai-dot ${mood}`} />
        <strong>{headline}</strong>
        <span className="ai-actions">
          <button disabled={testing} title="Asks for a small, known completion" onClick={() => void test()}>{testing ? "Testing…" : "Test"}</button>
          <button onClick={() => showSettings("ai")}>Settings</button>
        </span>
      </header>
      {status && "problem" in status && <p className="ai-error">{inlineCode(status.problem)}</p>}
      {up && !up.installed && <p className="ai-error">Get it with <code>ollama pull {model}</code></p>}

      <dl>
        <dt>Server</dt>
        <dd>{endpoint}{up && <span className="hint"> · Ollama {up.version}</span>}</dd>
        <dt>Model</dt>
        <dd>
          {model}
          {up?.installed && <span className="hint"> · {up.loaded ? "in memory" : keep ? "loading into memory…" : "not in memory: the first answer takes longer"}</span>}
        </dd>
        <dt id="ai-length">Length</dt>
        <dd>
          <select aria-labelledby="ai-length" value={length} onChange={(e) => update("ai.completion.length", e.target.value as typeof length)}>
            <option value="short">Short</option>
            <option value="line">Whole line</option>
            <option value="long">Several lines</option>
          </select>
        </dd>
        <dt id="ai-keep">Keep in memory</dt>
        <dd className="ai-keep">
          <button
            className="ai-switch"
            role="switch"
            aria-labelledby="ai-keep"
            aria-checked={keep}
            title="Keeps the model loaded while Brisa is open, so that the first answer after a pause is fast too"
            onClick={() => update("ai.completion.keepLoaded", !keep)}
          />
          <span className="hint">{keep ? "Loaded while Brisa is open" : "Ollama frees it when it is not used"}</span>
        </dd>
        <dt>Average time</dt>
        <dd>
          {duration(sums.average)}
          {sums.answered > 1 && <span className="hint"> · from {duration(sums.fastest)} to {duration(sums.slowest)}</span>}
        </dd>
        <dt>Since start</dt>
        <dd>
          {sums.answered} answered · {sums.accepted} accepted · {sums.cancelled} canceled
          {sums.failed > 0 && <span className="ai-error"> · {sums.failed} failed</span>}
        </dd>
      </dl>

      <h4>Last suggestion</h4>
      {last
        ? (
          <>
            <pre>{last.text}</pre>
            <p className="hint">{duration(last.ms)} · {OUTCOMES[last.outcome]} · {baseName(last.path)}</p>
          </>
        )
        : <p className="hint">None yet. Type at the end of a line and pause, or press Test.</p>}

      {list.length > 0 && (
        <>
          <h4>
            History
            <button onClick={clearSuggestions}>Clear</button>
          </h4>
          <table>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} title={s.error ?? s.text}>
                  <td>{new Date(s.at).toLocaleTimeString()}</td>
                  <td className="ai-time">{duration(s.ms)}</td>
                  <td className={s.outcome === "failed" ? "ai-error" : undefined}>{OUTCOMES[s.outcome]}</td>
                  <td>
                    {s.path === TEST.path ? TEST.path : <button className="ai-file" onClick={() => openFile(s.path)}>{baseName(s.path)}</button>}
                  </td>
                  <td className="ai-text">{s.error ?? s.text?.trim().split("\n")[0]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
