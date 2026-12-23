/** What the Git cards show in a project that is not trusted. */
import { askNow } from "./trust";

export const GitOff = ({ root }: { root: string }) => (
  <div className="center">
    Git is off until you trust this project
    <button className="primary" onClick={() => askNow(root)}>Trust This Project…</button>
  </div>
);
