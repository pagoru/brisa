import { fitMinimized, isMinimized, startRestore, toggleMaximize, toggleMinimize } from "./minimize";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

/** Just enough of a dockview group: panels keep params, constraints and sizes are recorded. */
function fakeGroup(height: number, shrinks = true) {
  const calls: unknown[] = [];
  const state = { maximized: false, attr: false };
  const panel = {
    params: {} as Record<string, unknown>,
    view: { content: { element: { style: { visibility: "" } } } },
    api: { updateParameters(p: Record<string, unknown>) { panel.params = { ...panel.params, ...p }; } },
  };
  const group = {
    height,
    panels: [panel],
    element: {
      dataset: {} as Record<string, string>,
      // A column of two cards.
      parentElement: { parentElement: { children: { length: 2 } } },
      toggleAttribute: (_: string, on: boolean) => (state.attr = on),
    },
    api: {
      setConstraints: (c: unknown) => calls.push(["constraints", c]),
      setSize: (s: { height: number }) => {
        calls.push(["size", s.height]);
        if (shrinks) group.height = s.height;
      },
      isMaximized: () => state.maximized,
      exitMaximized: () => (state.maximized = false),
      maximize: () => (state.maximized = true),
    },
  };
  return { group: group as never, calls, state };
}

Deno.test("minimizing keeps the height and restoring brings it back with real limits", () => {
  const { group, calls, state } = fakeGroup(300);
  toggleMinimize(group);
  same(isMinimized(group), true);
  same(state.attr, true);
  same(calls.at(-1), ["size", 37]);
  toggleMinimize(group);
  same(isMinimized(group), false);
  same(state.attr, false);
  // Dockview ignores undefined limits, so they must be numbers again.
  same(calls.at(-2), ["constraints", { minimumHeight: 100, maximumHeight: Number.MAX_SAFE_INTEGER }]);
  same(calls.at(-1), ["size", 300]);
});

Deno.test("minimizing leaves maximize first, and maximizing restores a minimized card", () => {
  const { group, state } = fakeGroup(300);
  state.maximized = true;
  toggleMinimize(group);
  same([state.maximized, isMinimized(group)], [false, true]);
  const api = { hasMaximizedGroup: () => state.maximized, exitMaximizedGroup: () => (state.maximized = false) } as never;
  toggleMaximize(api, group);
  same([state.maximized, isMinimized(group)], [true, false]);
  toggleMaximize(api, group);
  same(state.maximized, false);
});

Deno.test("a minimized card that cannot shrink is not resized on every layout change", () => {
  // Alone in its column: dockview keeps the height, and each resize fires another layout change.
  const { group, calls } = fakeGroup(300, false);
  toggleMinimize(group);
  const api = { groups: [group] } as never;
  for (let i = 0; i < 5; i++) fitMinimized(api);
  same(calls.filter((c) => (c as unknown[])[0] === "size").length, 1);
});

Deno.test("a minimized card fits again when the layout changes its height", () => {
  const { group, calls } = fakeGroup(300);
  toggleMinimize(group);
  (group as { height: number }).height = 120;
  fitMinimized({ groups: [group] } as never);
  same(calls.at(-1), ["size", 37]);
});

const NO_LIMIT = Number.MAX_SAFE_INTEGER;

Deno.test("dragging the edge of a minimized card opens it at the height it is left", () => {
  const { group, calls, state } = fakeGroup(300);
  toggleMinimize(group);
  const end = startRestore(group);
  // It grows from its tab bar, and a layout change on the way does not shrink it again.
  same(calls.at(-1), ["constraints", { minimumHeight: 37, maximumHeight: NO_LIMIT }]);
  (group as { height: number }).height = 180;
  const before = calls.length;
  fitMinimized({ groups: [group] } as never);
  same([calls.length, isMinimized(group), state.attr], [before, false, false]);
  end();
  same(calls.at(-1), ["constraints", { minimumHeight: 100, maximumHeight: NO_LIMIT }]);
  // Minimizing it again remembers the new height.
  toggleMinimize(group);
  toggleMinimize(group);
  same(calls.at(-1), ["size", 180]);
});

Deno.test("a card dragged open a little is never smaller than a card can be", () => {
  const { group, calls } = fakeGroup(300);
  toggleMinimize(group);
  const end = startRestore(group);
  (group as { height: number }).height = 80;
  end();
  same([isMinimized(group), calls.at(-1)], [false, ["size", 100]]);
});

Deno.test("a card left nearly closed is minimized again, with the height it had", () => {
  const { group, calls, state } = fakeGroup(300);
  toggleMinimize(group);
  const end = startRestore(group);
  (group as { height: number }).height = 50;
  end();
  same([isMinimized(group), state.attr, calls.at(-1)], [true, true, ["size", 37]]);
  toggleMinimize(group);
  same(calls.at(-1), ["size", 300]);
});
