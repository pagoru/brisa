/** The messages of a chat, and the field to write one. */
import { EditorView } from "@codemirror/view";
import type { DockviewApi } from "dockview-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { stashed, useProject } from "@brisa/parts/project";
import type { Chat, Message, Quote } from "@brisa/parts/chat/api";
import { ago, day, lasts, limit, note, span, time } from "./format";
import { clock, Face, lock, QuoteBox, Tag, useWork } from "./parts";
import { act } from "@brisa/parts/chat/store";

/** The lines selected in an editor that is in sight. */
function selection(root: string, dock: DockviewApi): Quote | undefined {
  for (const panel of dock.panels) {
    if (panel.view.contentComponent !== "editor" || !panel.api.isVisible || stashed(panel) || !panel.id.startsWith(`${root}/`)) continue;
    for (const element of panel.view.content.element.querySelectorAll<HTMLElement>(".cm-content")) {
      const view = EditorView.findFromDOM(element);
      if (!view || view.state.selection.main.empty) continue;
      const { from, to } = view.state.selection.main;
      const first = view.state.doc.lineAt(from), last = view.state.doc.lineAt(to);
      return { path: panel.id.slice(root.length + 1), from: first.number, to: last.number, code: view.state.sliceDoc(first.from, last.to) };
    }
  }
}

/** What is being written stays while another chat or card is on screen. */
const drafts = new Map<string, { text: string; quote?: Quote }>();

export function Conversation({ chat, dock }: { chat: Chat; dock: DockviewApi }) {
  const { root } = useProject();
  const [draft, setDraft] = useState(() => drafts.get(chat.id) ?? { text: "" });
  const [hint, setHint] = useState("");
  const { problem, run } = useWork();
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const now = useNow();
  useEffect(() => void drafts.set(chat.id, draft), [draft]);

  const last = chat.messages.at(-1);
  // Follows new messages, unless somebody scrolled up to read.
  useLayoutEffect(() => {
    if (atEnd.current || last?.state === "sending") list.current!.scrollTop = list.current!.scrollHeight;
  }, [last?.id]);
  // Also when a notice takes room from the list, or code gets its colors.
  useEffect(() => {
    const element = list.current!;
    const follow = new ResizeObserver(() => { if (atEnd.current) element.scrollTop = element.scrollHeight; });
    follow.observe(element);
    follow.observe(element.firstElementChild!);
    return () => follow.disconnect();
  }, []);

  const { text, quote } = draft;
  const empty = !text.trim() && !quote;
  const send = () => {
    if (empty) return;
    setHint("");
    setDraft({ text: "" });
    void run(() => act({ do: "send", chat: chat.id, text: text.trim(), quote })).then((sent) => !sent && setDraft((now) => (now.text || now.quote ? now : draft)));
  };
  const share = () => {
    const found = selection(root, dock);
    if (found) setDraft((now) => ({ ...now, quote: found }));
    setHint(found ? "" : "Select some code in the editor first");
  };

  const culprit = chat.members.find((m) => m.login.toLowerCase() === chat.damage?.toLowerCase());
  const waiting = chat.messages.some((m) => m.state === "sending");
  const sends = limit(chat, waiting, now);
  return (
    <>
      <div className="chat-list" ref={list} onScroll={({ currentTarget: e }) => { atEnd.current = e.scrollHeight - e.scrollTop - e.clientHeight < 40; }}>
        <div className="chat-all">
          {!chat.messages.length && <div className="center">Nobody has written yet</div>}
          {chat.messages.map((m, i) => <Row key={m.id} chat={chat} message={m} before={chat.messages[i - 1]} last={m === last} now={now} />)}
        </div>
      </div>
      {chat.damage !== null && (
        <div className="git-stopped">
          <span><b>{culprit?.name ?? (chat.damage ? `@${chat.damage}` : "Someone")}</b> {culprit && <Tag login={culprit.login} />} deleted messages from the repository. Nothing is lost: Brisa put them back.</span>
          <button className="primary" onClick={() => void run(() => act({ do: "dismiss", chat: chat.id }))}>OK</button>
          {culprit && !culprit.me && chat.owner && (
            <button onClick={() => void run(async () => (await act({ do: "remove", chat: chat.id, id: culprit.id }), await act({ do: "dismiss", chat: chat.id })))}>Remove {culprit.name}</button>
          )}
        </div>
      )}
      {chat.problem && (
        <div className="git-stopped">
          <span title={chat.problem}>
            {/not found|HTTP 40[34]|denied/i.test(chat.problem)
              ? <>GitHub does not let this account use {chat.repo} anymore. Messages wait here.</>
              : "GitHub cannot be reached. Messages wait here and go out when it is back."}
          </span>
        </div>
      )}
      <div className="git-message chat-write">
        {quote && <QuoteBox quote={quote} onClose={() => setDraft({ text })} />}
        <textarea
          value={text}
          placeholder={`Message ${chat.name}`}
          aria-label={`Message ${chat.name}`}
          maxLength={16_000}
          onChange={(e) => setDraft((now) => ({ ...now, text: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
        />
        <div className="chat-limits hint">
          <span className="chat-limit" title={`GitHub recommends ${chat.limit} pushes a minute for a repository, shared by everyone in it. Each comes back after a minute. Messages written close together go out in one.`}>
            <span className="chat-bars" aria-hidden>{sends.bars.map((full, i) => <span key={i}><span style={{ width: `${full * 100}%` }} /></span>)}</span>
            {sends.text}
          </span>
          {chat.days > 0 && <span className="chat-limit" title="After this time every Brisa in the chat deletes the key that opens the message.">{clock}Disappears in {lasts(chat.days)}</span>}
        </div>
        <div className="git-commit-buttons">
          <button className="primary" disabled={empty} onClick={send}>Send</button>
          <button className="secondary" title="Add the lines selected in the editor" onClick={share}>Add Selection</button>
          <span className="git-gap" />
          <span className={problem ? "error-text chat-state" : "hint chat-state"} title={problem}>{problem || hint || (chat.checked ? `Checked ${ago(now - chat.checked)}` : "")}</span>
        </div>
      </div>
    </>
  );
}

/** The time, each second. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // What just arrived is never in the future.
  return Math.max(now, Date.now() - 1000);
}

function Row({ chat, message: m, before, last, now }: { chat: Chat; message: Message; before?: Message; last: boolean; now: number }) {
  const [busy, setBusy] = useState(false);
  const label = day(m.at, now);
  const newDay = (!before || day(before.at, now) !== label) && <div className="chat-day">{label}</div>;
  if (m.note) return <>{newDay}<div className="chat-note">{lock}<span>{note(m)}</span></div></>;
  const author = chat.members.find((o) => o.id === m.by);
  const first = !!newDay || !before || !!before.note || before.by !== m.by || m.at - before.at > 600;
  const left = m.until ? `Disappears in ${span(m.until - now / 1000)}` : "";
  return (
    <>
      {newDay}
      <div className={first ? "chat-row first" : "chat-row"}>
        {first && (
          <>
            <Face name={m.name} tone={author?.tone ?? 260} picture={author?.picture ?? ""} />
            <div className="chat-by"><b>{m.me ? "You" : m.name}</b>{!m.me && <Tag login={author?.login} />}<time className="hint" title={left}>{time(m.at)}</time></div>
          </>
        )}
        <div className="chat-text" title={left}>
          {m.text}
          {m.quote && <QuoteBox quote={m.quote} />}
          {m.state === "failed" && (
            <div className="chat-failed">Not sent <button disabled={busy} onClick={() => (setBusy(true), void act({ do: "retry", chat: chat.id }).catch(() => {}).finally(() => setBusy(false)))}>Try Again</button></div>
          )}
          {last && m.state === "sending" && <div className="hint">{chat.next > now ? `Waits ${Math.ceil((chat.next - now) / 1000)} s for GitHub's limit` : "Sending…"}</div>}
          {last && m.state === "sent" && <div className="hint">Sent</div>}
        </div>
      </div>
    </>
  );
}
