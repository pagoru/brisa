/** Settings > AI: the keys that accept a suggestion, recorded by pressing them. Kept in `editor.keymapOverrides`. */
import { useEffect, useState } from "react";
import { MAC } from "../keys";
import { activeBindings, pauseShortcuts } from "../keymap";
import { acceptKeyProblem, bindingsFor, keyLabel, keyOf, normalKey, type KeymapName } from "../keymap/bindings";
import { layerOf, setKeys, useSettings } from "../settings/store";

const ACTION = "InsertInlineCompletionAction";

export function AcceptKeys() {
  const state = useSettings();
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState("");
  const keys = activeBindings()[ACTION];
  const layer = layerOf("editor.keymapOverrides");
  const broken = layer === "user" ? state.broken : state.localBroken;
  const byProject = "editor.keymapOverrides" in state.project;
  const off = broken || byProject;
  const changed = ACTION in (state[layer]["editor.keymapOverrides"] ?? {});

  useEffect(() => {
    if (!recording) return;
    const resume = pauseShortcuts();
    const stop = () => setRecording(false);
    const press = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return stop();
      const key = keyOf(e, MAC);
      // Only a modifier so far.
      if (!key) return;
      const why = acceptKeyProblem(key, activeBindings(), MAC);
      setProblem(why ?? "");
      if (why) return;
      const now = activeBindings()[ACTION];
      if (!now.some((k) => normalKey(k, MAC) === normalKey(key, MAC))) setKeys(ACTION, [...now, key]);
      stop();
    };
    window.addEventListener("keydown", press, true);
    window.addEventListener("pointerdown", stop);
    window.addEventListener("blur", stop);
    return () => {
      resume();
      window.removeEventListener("keydown", press, true);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("blur", stop);
    };
  }, [recording]);

  const remove = (key: string) => {
    setProblem("");
    setKeys(ACTION, keys.filter((k) => k !== key));
  };
  const standard = bindingsFor(state.values["editor.keymap"] as KeymapName, MAC)[ACTION].map((k) => keyLabel(k, MAC)).join(", ");
  return (
    <div className="group accept-keys">
      <div className={changed ? "option modified" : "option"}>
        <div className="about">
          <div className="title">
            Keys that accept
            {changed && (
              <button className="reset" title={`Back to ${standard}`} disabled={off} onClick={() => (setProblem(""), setKeys(ACTION, undefined))}>↺ Reset</button>
            )}
          </div>
          <p>They accept only while a suggestion shows. The rest of the time they do what they always do. Esc dismisses it.</p>
          {!keys.length && <p>Without keys, a suggestion can only be typed or dismissed.</p>}
          {problem && <p className="error" role="alert">{problem}</p>}
          {byProject && <p className="override">Set by this project’s brisa.json, which wins here.</p>}
          <code>editor.keymapOverrides</code>
        </div>
        <div className="keys">
          {keys.map((key) => (
            <kbd key={key}>
              {keyLabel(key, MAC)}
              <button aria-label={`Remove ${keyLabel(key, MAC)}`} title="Remove" disabled={off} onClick={() => remove(key)}>×</button>
            </kbd>
          ))}
          <button className="action" disabled={off} aria-pressed={recording} onClick={() => (setProblem(""), setRecording(true))}>
            {recording ? "Press a key… (Esc cancels)" : "Add a key"}
          </button>
        </div>
      </div>
    </div>
  );
}
