import { useRead } from "../krv/use";
export { fail, usePanels, type Panels } from "../krv/use";
export const useLite = <T,>(id: string, get: () => Promise<T>, keys: unknown[] = []) => useRead("brisa:sqlite", id, get, keys);
