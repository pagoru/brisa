/**
 * Back and Forward, as in IntelliJ: the places the cursor jumped to, per project, like a browser's
 * history. Moves near the current place update it; a jump farther away or to another file adds a place.
 */

export type Place = { path: string; line: number; column: number };

/** Lines a move may cover and still count as the same place. */
const NEAR = 10;
/** Places kept per project. */
const MAX = 100;

export class Places {
  private list: Place[] = [];
  private index = -1;
  /** Set while Back or Forward opens a place, so arriving there is not a new visit. */
  private going?: Place;

  private near = (a: Place, b: Place) => a.path === b.path && Math.abs(a.line - b.line) < NEAR;

  /** The cursor is at `place`. */
  visit(place: Place) {
    if (this.going && this.near(this.going, place)) return;
    this.going = undefined;
    const current = this.list[this.index];
    if (current && this.near(current, place)) {
      this.list[this.index] = place;
      return;
    }
    this.list = [...this.list.slice(Math.max(0, this.index + 1 - MAX + 1), this.index + 1), place];
    this.index = this.list.length - 1;
  }

  /** The place before the current one, now current; undefined at the start. */
  back(): Place | undefined {
    if (this.index <= 0) return undefined;
    return (this.going = this.list[--this.index]);
  }

  /** The place after the current one, now current; undefined at the end. */
  forward(): Place | undefined {
    if (this.index >= this.list.length - 1) return undefined;
    return (this.going = this.list[++this.index]);
  }

  /** For tests. */
  get state() {
    return { list: this.list, index: this.index };
  }
}

const byProject = new Map<string, Places>();

/** The history of the project at `root`. */
export const placesOf = (root: string) => {
  let places = byProject.get(root);
  if (!places) byProject.set(root, (places = new Places()));
  return places;
};
