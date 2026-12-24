import { useEffect } from "react";
import { itemOf, useItems } from "./host";

/** In the place of a panel until its plugin has started, which this asks for. */
export function StartingPanel({ id, start }: { id: string; start: () => void }) {
  useItems();
  const error = itemOf(id)?.error;
  useEffect(() => void start(), []);
  return error
    ? <div className="kit-failed"><span>{id} could not start</span><pre>{error}</pre><button type="button" className="kit-button" onClick={start}>Try Again</button></div>
    : <div className="center"><span className="spinner" /></div>;
}
export const Starting = (props: { id: string; start: () => void }) => <StartingPanel {...props} />;
