/** One control per kind of setting. */
import { useState } from "react";
import { SchemePicker } from "../schemes/SchemePicker";
import { monospaceFonts } from "./fonts";
import { registryClearCache } from "../backend";
import { message } from "../dialog";
import type { Definition } from "./schema";

/** What a `button` setting does, by its `action`. */
const actions: Record<string, () => Promise<void>> = {
  "registry.clearCache": () => registryClearCache().then(() => message("Saved package searches were cleared.", { title: "Package search cache" })),
};

type Props = { definition: Definition; value: unknown; disabled: boolean; onChange: (value: unknown) => void };

export function Control({ definition: it, ...props }: Props) {
  if (it.type === "boolean") return <Switch label={it.label} {...props} />;
  if (it.type === "number") return <NumberField definition={it} {...props} />;
  if (it.type === "font") return <FontPicker {...props} />;
  if (it.type === "field") return <TextField label={it.label} fallback={it.default} {...props} />;
  if (it.type === "scheme") return <SchemePicker {...props} value={props.value as string} />;
  if (it.type === "button") {
    return (
      <button className="setting-button" disabled={props.disabled} onClick={() => void actions[it.action]?.().catch((e) => message(String(e), { title: it.label, kind: "error" }))}>
        {it.button}
      </button>
    );
  }
  if (it.type === "text" || it.type === "keys") return null;
  const options = Object.entries(it.options);
  const themes = it.label === "Theme";
  return (
    <div className={themes ? "themes" : "segmented"} role="radiogroup" aria-label={it.label}>
      {options.map(([id, label]) => (
        <button
          key={id}
          role="radio"
          aria-checked={props.value === id}
          disabled={props.disabled}
          onClick={() => props.onChange(id)}
        >
          {themes && <Swatch theme={id} />}
          {label}
        </button>
      ))}
    </div>
  );
}

/** A tiny window drawn with that theme's colors. */
const Swatch = ({ theme }: { theme: string }) => (
  <span className="swatch" data-theme={theme}>
    <span className="side" />
    <span className="code">
      <i className="keyword" />
      <i className="function" />
      <i className="string" />
      <i className="plain" />
    </span>
  </span>
);

function Switch({ label, value, disabled, onChange }: Omit<Props, "definition"> & { label: string }) {
  return (
    <button
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={value === true}
      disabled={disabled}
      onClick={() => onChange(value !== true)}
    />
  );
}

type NumberProps = Props & { definition: Extract<Definition, { type: "number" }> };

function NumberField({ definition: { min, max, step, unit, slider, label }, value, disabled, onChange }: NumberProps) {
  /** What is being typed; applied on Enter or when the field is left. */
  const [typed, setTyped] = useState<string>();
  const current = value as number;
  const decimals = String(step).split(".")[1]?.length ?? 0;
  const commit = (next: number) => {
    setTyped(undefined);
    if (!Number.isFinite(next)) return;
    const clamped = Math.min(max, Math.max(min, Number(next.toFixed(decimals))));
    if (clamped !== current) onChange(clamped);
  };

  if (slider) {
    return (
      <div className="slider">
        <input
          type="range"
          aria-label={label}
          {...{ min, max, step, disabled }}
          value={current}
          onChange={(e) => commit(e.target.valueAsNumber)}
        />
        <output>
          {current.toFixed(decimals)}
          {unit && ` ${unit}`}
        </output>
      </div>
    );
  }
  return (
    <div className="stepper">
      <button aria-label={`Decrease ${label}`} disabled={disabled || current <= min} onClick={() => commit(current - step)}>
        −
      </button>
      <input
        aria-label={label}
        inputMode="decimal"
        disabled={disabled}
        value={typed ?? current}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => typed !== undefined && commit(Number(typed || NaN))}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <button aria-label={`Increase ${label}`} disabled={disabled || current >= max} onClick={() => commit(current + step)}>
        +
      </button>
      {unit && <span className="unit">{unit}</span>}
    </div>
  );
}

/** Applied on Enter or when the field is left. Emptying it goes back to the default. */
function TextField({ label, fallback, value, disabled, onChange }: Omit<Props, "definition"> & { label: string; fallback: string }) {
  const [typed, setTyped] = useState<string>();
  return (
    <div className="font">
      <input
        aria-label={label}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        disabled={disabled}
        placeholder={fallback || "Automatic"}
        value={typed ?? (value as string)}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => {
          if (typed !== undefined) onChange(typed.trim() || fallback);
          setTyped(undefined);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </div>
  );
}

const CUSTOM = "\0custom";

function FontPicker({ value, disabled, onChange }: Omit<Props, "definition">) {
  const family = value as string;
  const fonts = monospaceFonts();
  const [custom, setCustom] = useState(() => family !== "" && !fonts.includes(family));
  const [typed, setTyped] = useState<string>();
  const showCustom = custom || (family !== "" && !fonts.includes(family));
  return (
    <div className="font">
      <select
        aria-label="Font family"
        disabled={disabled}
        value={showCustom ? CUSTOM : family}
        onChange={(e) => {
          setCustom(e.target.value === CUSTOM);
          if (e.target.value !== CUSTOM) onChange(e.target.value);
        }}
      >
        <option value="">Default (Monaco)</option>
        {fonts.map((name) => <option key={name}>{name}</option>)}
        <option value={CUSTOM}>Other…</option>
      </select>
      {showCustom && (
        <input
          placeholder="Font name"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          disabled={disabled}
          value={typed ?? family}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={() => {
            if (typed !== undefined) onChange(typed.trim());
            setTyped(undefined);
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      )}
    </div>
  );
}
