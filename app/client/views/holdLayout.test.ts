import type { DockviewApi } from "dockview-react";
import { answer, cardArea } from "./holdLayout.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

Deno.test("reads are answered without measuring until they are restored", () => {
  let measured = 0;
  class Box {
    constructor(public tab: boolean) {}
    get width() {
      measured++;
      return 80;
    }
    rect() {
      measured++;
      return 90;
    }
  }
  const [tab, card] = [new Box(true), new Box(false)];
  const reply = (el: Element, read: () => unknown) => ((el as unknown as Box).tab ? 0 : read());
  const undo = [answer(Box.prototype, "width", reply), answer(Box.prototype, "rect", reply)];
  same([tab.width, tab.rect(), measured], [0, 0, 0]);
  same([card.width, card.rect(), measured], [80, 90, 2]);
  undo.forEach((restore) => restore());
  same([tab.width, tab.rect(), measured], [80, 90, 4]);
});

Deno.test("the card area is the one of the project that asks, not the first in the page", () => {
  const dock = (area: string) => ({ groups: [{ element: { closest: () => area } }] }) as unknown as DockviewApi;
  same([cardArea(dock("first")), cardArea(dock("second"))], ["first", "second"]);
  same(cardArea({ groups: [] } as unknown as DockviewApi) === undefined, true);
});
