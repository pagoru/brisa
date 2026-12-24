# Components

What Brisa's own panels are made of. They follow the theme, the font size and the keyboard by themselves. In TypeScript any other React component and CSS works too: colors are variables, see [theme.md](theme.md). Rust has only these, and Brisa draws them.

All take `tone`, `title` (shown on hover) and, in lists, `menu`.

```ts api
export type Tone = "normal" | "dim" | "accent" | "good" | "warning" | "bad";
/** A name of Brisa's icons, or the path of an SVG in the plugin. */
export type Icon = string;
type Common = { tone?: Tone; title?: string; children?: ReactNode };
type RowProps = Common & { icon?: Icon; hint?: string; end?: ReactNode; depth?: number; selected?: boolean; bar?: number; menu?: MenuItem[]; onClick?: () => void; onOpen?: () => void };

export function Text(props: Common & { code?: boolean; strong?: boolean }): ReactNode;
/** Draws only what is in sight, so it can hold 100,000 rows. */
export function List(props: Common): ReactNode;
export function Row(props: RowProps): ReactNode;
export function Tree<T>(props: { items: T[]; id: (it: T) => string; under: (it: T) => T[] | undefined; row: (it: T) => RowProps & { label: string } }): ReactNode;
export function Table(props: { columns: string[]; rows: ReactNode[][]; onClick?: (row: number) => void }): ReactNode;
export function Button(props: Common & { main?: boolean; icon?: Icon; disabled?: boolean; onClick: () => void }): ReactNode;
export function Field(props: { label?: string; value: string; placeholder?: string; lines?: number; secret?: boolean; error?: string; onChange: (value: string) => void; onEnter?: () => void }): ReactNode;
export function Select<T extends string>(props: { label?: string; value?: T; options: readonly T[] | Record<T, string>; onChange: (value: T) => void }): ReactNode;
export function Segmented<T extends string>(props: { value?: T; options: readonly T[] | Record<T, string>; onChange: (value: T) => void }): ReactNode;
export function Switch(props: { label: string; on: boolean; onChange: (on: boolean) => void }): ReactNode;
export function Tabs(props: { tabs: Record<string, ReactNode>; first?: string }): ReactNode;
/** Two parts with a line to drag between them. One of them alone when narrow. */
export function Split(props: { first: ReactNode; second?: ReactNode; size?: number; down?: boolean }): ReactNode;
export function Toolbar(props: Common): ReactNode;
export function Section(props: Common & { label: string; folds?: boolean }): ReactNode;
export function Notice(props: Common & { onClose?: () => void }): ReactNode;
export function Empty(props: Common): ReactNode;
export function Loading(props: { text?: string; part?: number }): ReactNode;
export function Code(props: { text: string; language?: string; onChange?: (text: string) => void }): ReactNode;
export function Markdown(props: { text: string }): ReactNode;
export function Image(props: { path: string; width?: number }): ReactNode;
export function Chart(props: { kind: "line" | "bars"; series: Record<string, number[]>; labels?: string[] }): ReactNode;
/** 1536 as "1.5 KB". */
export function bytes(size: number): string;
/** A time as "3 minutes ago". */
export function ago(time: number): string;
```

In Rust: [ui-rust.md](ui-rust.md).
