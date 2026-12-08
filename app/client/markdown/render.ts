/**
 * Markdown to HTML for the preview. The window can run Brisa's commands, so nothing written in a
 * file may become markup of its own: raw HTML is reduced to its text, and markdown-it drops
 * `javascript:` and similar links.
 */
import MarkdownIt from "markdown-it";

export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);

const md = new MarkdownIt({ html: true, linkify: true });
// Otherwise `README.md` is a link, `.md` being a country domain.
md.linkify.set({ fuzzyLink: false });

// Comments, scripts and styles go whole; other tags leave their text.
const HIDDEN = /<!--[\s\S]*?(-->|$)|<(script|style)\b[\s\S]*?(<\/\2\s*>|$)|<[^>]*(>|$)/gi;
const textOnly = (html: string) => md.utils.escapeHtml(html.replace(HIDDEN, ""));
md.renderer.rules.html_inline = (tokens, i) => (/^<br\b/i.test(tokens[i].content) ? "<br>" : textOnly(tokens[i].content));
md.renderer.rules.html_block = (tokens, i) => {
  const text = textOnly(tokens[i].content).trim();
  return text && `<p>${text}</p>\n`;
};

// The card fills `src` in from `data-src`, so the window never requests a path by itself.
md.renderer.rules.image = (tokens, i, options, env, self) => {
  const token = tokens[i];
  const escape = md.utils.escapeHtml;
  const title = token.attrGet("title");
  const alt = self.renderInlineAsText(token.children ?? [], options, env);
  return `<img data-src="${escape(String(token.attrGet("src") ?? ""))}" alt="${escape(alt)}"${title ? ` title="${escape(String(title))}"` : ""}>`;
};

/** The ids GitHub gives headings, so `#a-heading` links work. */
md.core.ruler.push("heading_ids", ({ tokens }) => {
  const seen = new Map<string, number>();
  tokens.forEach((token, i) => {
    if (token.type !== "heading_open") return;
    const text = (tokens[i + 1].children ?? []).map((child) => child.content).join("");
    const slug = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    token.attrSet("id", count ? `${slug}-${count}` : slug);
  });
});

/** `- [ ]` and `- [x]` as checkboxes. */
md.core.ruler.push("task_lists", ({ tokens, Token }) => {
  tokens.forEach((token, i) => {
    if (token.type !== "inline" || tokens[i - 2]?.type !== "list_item_open") return;
    const first = token.children?.[0];
    const mark = first?.type === "text" && /^\[([ xX])\](\s+|$)/.exec(first.content);
    if (!first || !mark) return;
    first.content = first.content.slice(mark[0].length);
    const box = new Token("task_box", "input", 0);
    box.meta = { done: mark[1] !== " " };
    token.children!.unshift(box);
    tokens[i - 2].attrSet("class", "task");
  });
});
md.renderer.rules.task_box = (tokens, i) => `<input type="checkbox" disabled${tokens[i].meta?.done ? " checked" : ""}> `;

export function renderMarkdown(source: string) {
  // Front matter is data about the file, shown as the YAML it is rather than as a heading.
  return md.render(source.replace(/^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/, "```yaml\n$1\n```"));
}

export type Target = { anchor: string } | { web: string } | { file: string } | null;

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Where a link or image address in `path` points. A leading `/` is the project folder, as on GitHub. */
export function target(href: string, path: string, root: string): Target {
  if (href.startsWith("#")) return { anchor: decode(href.slice(1)) };
  if (/^https?:\/\//i.test(href)) return { web: href };
  // Any other scheme, such as `mailto:`.
  if (/^[a-z][a-z0-9+.-]+:|^\/\//i.test(href)) return null;
  const relative = decode(href.replace(/[?#].*$/, ""));
  if (!relative) return null;
  const parts = (relative.startsWith("/") ? root : path.slice(0, path.lastIndexOf("/"))).split("/");
  for (const part of relative.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return { file: parts.join("/") };
}
