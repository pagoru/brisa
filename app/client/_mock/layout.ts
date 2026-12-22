import { useSyncExternalStore } from "react";
let layout = "languages";
export const setLayout = (next: string) => { layout = next; dispatchEvent(new Event("mock:layout")); };
export const useLayout = () => useSyncExternalStore((f) => (addEventListener("mock:layout", f), () => removeEventListener("mock:layout", f)), () => layout);
