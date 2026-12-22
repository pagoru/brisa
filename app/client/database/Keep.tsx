/** Where the passwords of a connection are kept. */
import { useEffect, useState } from "react";
import { dbKeychain, type Keep } from "./api";
import { failure, said } from "./format";

const PLACES: Record<Keep, { label: string; about: string }> = {
  none: { label: "Don’t save", about: "The password is asked for when it connects." },
  keychain: { label: "System keychain", about: "Saved in the system’s keychain." },
  file: { label: "Encrypted file", about: "Saved with AES-256-GCM in a file of Brisa. One master password opens all of them, once each time you run Brisa." },
};

/** Why there is no keychain; empty when there is one, and until that is known. */
export function useNoKeychain() {
  const [why, setWhy] = useState("");
  useEffect(() => {
    let gone = false;
    const show = (f: unknown) => !gone && f && setWhy(said(failure(f)));
    dbKeychain().then(show, show);
    return () => void (gone = true);
  }, []);
  return why;
}

export function KeepSelect({ value, noKeychain, onChange }: { value: Keep; noKeychain: string; onChange: (keep: Keep) => void }) {
  return (
    <select value={value} aria-label="Save the password" onChange={(e) => onChange(e.target.value as Keep)}>
      {Object.entries(PLACES).map(([keep, { label }]) => {
        const missing = keep === "keychain" && !!noKeychain;
        return <option key={keep} value={keep} disabled={missing}>{label}{missing && " (not available)"}</option>;
      })}
    </select>
  );
}

export const KeepHint = ({ value, noKeychain }: { value: Keep; noKeychain: string }) => (
  <p className="hint">{value === "keychain" && noKeychain ? noKeychain : PLACES[value].about}</p>
);
