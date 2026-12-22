/** The control of `editor.colorScheme`: the list, and ways to start a scheme of your own. */
import { open } from "@tauri-apps/plugin-dialog";
import { message } from "../dialog";
import { useProject } from "../project";
import { sorted } from "../settings/order";
import { bundled } from "./bundled";
import { isDark, resolve, THEME } from "./scheme";
import { copyScheme, importScheme, schemePath, useSchemes } from "./store";

const failed = (e: unknown) => void message(e instanceof Error ? e.message : String(e), { kind: "error" });

export function SchemePicker({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (id: string) => void }) {
  const { files, schemes } = useSchemes();
  const { openFile } = useProject();
  const mine = files.filter(({ id }) => !(id in bundled) && id !== THEME);
  const own = mine.some(({ id }) => id === value);
  const missing = value !== THEME && !(value in schemes);
  const group = (dark: boolean) => Object.keys(bundled).filter((id) => isDark(resolve(id, schemes)!) === dark);
  const options = (ids: string[]) => sorted(ids, (id) => schemes[id]?.name ?? id).map((id) => <option key={id} value={id}>{schemes[id].name}</option>);

  const copy = () => void copyScheme().then(openFile).catch(failed);
  const choose = async () => {
    const path = await open({ title: "Import IntelliJ Color Scheme", filters: [{ name: "IntelliJ color scheme", extensions: ["icls", "xml"] }] });
    if (path) await importScheme(path);
  };
  return (
    <div className="font scheme">
      <select aria-label="Color scheme" disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value={THEME}>The theme’s</option>
        {missing && <option value={value}>{value} (not found)</option>}
        {mine.length > 0 && <optgroup label="Yours">{options(mine.map(({ id }) => id))}</optgroup>}
        <optgroup label="Dark">{options(group(true))}</optgroup>
        <optgroup label="Light">{options(group(false))}</optgroup>
      </select>
      <div className="scheme-buttons">
        {own && <button onClick={() => openFile(schemePath(value))}>Edit</button>}
        <button disabled={disabled} title="Start a scheme of your own from this one" onClick={copy}>Copy</button>
        <button disabled={disabled} title="Import a scheme exported from an IntelliJ IDE (.icls)" onClick={() => void choose().catch(failed)}>Import…</button>
      </div>
    </div>
  );
}
