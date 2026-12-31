import { applyMinimized, fitMinimized, isMinimized, startRestore, toggleMaximize, toggleMinimize } from "./minimize";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

/** Just enough of a dockview group: panels keep params, constraints and sizes are recorded. */
function fakePanel() {
  const panel = {
    params: {} as Record<string, unknown>,
    view: { content: { element: { style: { visibility: "" } } } },
    api: { updateParameters(p: Record<string, unknown>) { panel.params = { ...panel.params, ...p }; } },
  };
  return panel;
}

function fakeGroup(height: number, shrinks = true) {
  const calls: unknown[] = [];
  const state = { maximized: false, attr: false };
  const group = {
    height,
    panels: [fakePanel()],
    element: {
      dataset: {} as Record<string, string>,
      // A column of two cards.
      parentElement: { parentElement: { children: { length: 2 } } },
      hasAttribute: () => state.attr,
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
  return { group: group as never, calls, state, panels: group.panels };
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

const hidden = (panels: ReturnType<typeof fakePanel>[]) => panels.map((p) => p.view.content.element.style.visibility);

Deno.test("a card that joins a minimized one opens it, with real limits and its height", () => {
  const { group, calls, state, panels } = fakeGroup(300);
  toggleMinimize(group);
  panels.push(fakePanel());
  fitMinimized({ groups: [group] } as never);
  same([isMinimized(group), state.attr, hidden(panels)], [false, false, ["", ""]]);
  same(calls.slice(-2), [["constraints", { minimumHeight: 100, maximumHeight: NO_LIMIT }], ["size", 300]]);
  // Settled: the next change does nothing more.
  const before = calls.length;
  fitMinimized({ groups: [group] } as never);
  same(calls.length, before);
  // And it does not come back minimized when the other card closes.
  panels.pop();
  same(isMinimized(group), false);
});

Deno.test("a card moved out of a minimized one shows in an open group, and is minimized alone", () => {
  const from = fakeGroup(300);
  toggleMinimize(from.group);
  const moved = from.panels[0];
  const to = fakeGroup(200);
  to.panels.push(moved);
  fitMinimized({ groups: [to.group] } as never);
  same([isMinimized(to.group), hidden(to.panels), moved.params.minimized], [false, ["", ""], undefined]);
  same(to.calls.some((c) => (c as unknown[])[0] === "size"), false);

  toggleMinimize(from.group);
  const alone = fakeGroup(200);
  alone.panels.splice(0, 1, moved);
  fitMinimized({ groups: [alone.group] } as never);
  same([isMinimized(alone.group), alone.state.attr, hidden(alone.panels)], [true, true, ["hidden"]]);
});

Deno.test("a layout saved while it was stuck opens well", () => {
  const { group, calls, panels } = fakeGroup(37);
  panels[0].params = { minimized: true, restore: 250 };
  panels.push(fakePanel());
  applyMinimized({ groups: [group] } as never);
  same([isMinimized(group), calls.at(-1)], [false, ["size", 250]]);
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

Deno.test("opening a layout keeps the height of a small card, and gives one to a card stuck at its tab bar", () => {
  const small = fakeGroup(97);
  applyMinimized({ groups: [small.group] } as never);
  same(small.calls, [["constraints", { minimumHeight: 100, maximumHeight: NO_LIMIT }]]);
  const stuck = fakeGroup(37);
  applyMinimized({ groups: [stuck.group] } as never);
  same(stuck.calls.at(-1), ["size", 300]);
});

Deno.test("a minimized card that joins a small open group does not resize it", () => {
  const from = fakeGroup(300);
  toggleMinimize(from.group);
  const to = fakeGroup(97);
  to.panels.push(from.panels[0]);
  fitMinimized({ groups: [to.group] } as never);
  same([isMinimized(to.group), to.calls.some((c) => (c as unknown[])[0] === "size")], [false, false]);
});
