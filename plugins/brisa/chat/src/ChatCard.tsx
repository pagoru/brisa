/** Encrypted chat with other people who use Brisa. See docs/chat.md. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useState } from "react";
import { githubStatus, openOutside } from "@brisa/parts/backend";
import { ask } from "@brisa/parts/dialog";
import { Dropdown } from "@brisa/parts/Dropdown";
import { ErrorText } from "@brisa/parts/ErrorText";
import { GithubAccount } from "@brisa/parts/GithubAccount";
import { icons } from "@brisa/parts/icons";
import { chatLook, type Chat, type Invitation, type View } from "@brisa/parts/chat/api";
import { KeyFile, OpenKeys, Other, pickKeys } from "./computers";
import { Conversation } from "./Conversation";
import { Days, Invite, Members, New, ProfileBox } from "./dialogs";
import { lasts, others } from "./format";
import { clock, dots, lock, people, Person, useWork } from "./parts";
import { act, load, showOne, unlock, useChat } from "@brisa/parts/chat/store";
import "@brisa/parts/git/git.css";
import "@brisa/parts/markdown/markdown.css";
import "@brisa/parts/newProject.css";
import "@brisa/parts/chat/chat.css";

type Dialog = "invite" | "members" | "days" | "new" | "other" | "file" | "profile";

export function ChatCard({ api, containerApi }: IDockviewPanelProps) {
  const { view, locked, problem, current } = useChat();
  const [dialog, setDialog] = useState<Dialog>();
  const [visible, setVisible] = useState(api.isVisible);
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    const focus = () => setFocused(document.hasFocus());
    window.addEventListener("focus", focus);
    window.addEventListener("blur", focus);
    return () => {
      listener.dispose();
      window.removeEventListener("focus", focus);
      window.removeEventListener("blur", focus);
    };
  }, [api]);
  const looking = visible && focused;
  // The core checks GitHub more often while somebody looks.
  useEffect(() => {
    if (!looking) return;
    void load();
    const look = () => void chatLook().catch(() => {});
    look();
    const timer = setInterval(look, 10_000);
    return () => clearInterval(timer);
  }, [looking]);

  const chat = view?.chats.find((c) => c.id === current) ?? view?.chats[0];
  useEffect(() => {
    if (looking && chat?.unread) void act({ do: "read", chat: chat.id }).catch(() => {});
  }, [looking, chat?.id, chat?.unread]);

  if (locked) {
    return (
      <div className="chat git">
        <div className="center">
          <span>Your chats are locked.</span>
          <button className="primary" onClick={() => void unlock()}>Unlock…</button>
        </div>
      </div>
    );
  }
  if (!view) return <div className="chat git">{problem && <ErrorText title="Chat" text={problem} />}</div>;

  const close = () => setDialog(undefined);
  return (
    <div className="chat git">
      {chat && <Bar view={view} chat={chat} show={setDialog} />}
      {!!chat && <Computers view={view} />}
      {!!chat && view.invitations.map((i) => <Asks key={`${i.id} ${i.chat}`} invitation={i} />)}
      {chat ? <Page key={chat.id} chat={chat} dock={containerApi} /> : <Nothing view={view} show={setDialog} />}
      {problem && <ErrorText title="Chat" text={problem} />}
      {dialog === "invite" && chat && <Invite chat={chat} onClose={close} />}
      {dialog === "members" && chat && <Members chat={chat} onClose={close} onProfile={() => setDialog("profile")} />}
      {dialog === "days" && chat && <Days chat={chat} onClose={close} />}
      {dialog === "new" && <New login={view.login || "you"} onClose={close} onCreated={() => setDialog("invite")} />}
      {dialog === "other" && <Other login={view.login} onFile={() => setDialog("file")} onClose={close} />}
      {dialog === "file" && <KeyFile onClose={close} />}
      {dialog === "profile" && view.profile && <ProfileBox profile={view.profile} login={view.login} onClose={close} />}
    </div>
  );
}

function Page({ chat, dock }: { chat: Chat; dock: IDockviewPanelProps["containerApi"] }) {
  const { problem, run } = useWork();
  if (chat.standing === "in") return <Conversation chat={chat} dock={dock} />;
  return (
    <div className="center">
      {chat.standing === "joining"
        ? <span>Waiting for @{chat.by}&apos;s Brisa to let you in. It has to be open.</span>
        : <span>You are not in this chat anymore.</span>}
      <button onClick={() => void run(() => act({ do: "leave", chat: chat.id }))}>{chat.standing === "joining" ? "Cancel" : "Remove from the List"}</button>
      {problem && <span className="error-text">{problem}</span>}
    </div>
  );
}

function Bar({ view, chat, show }: { view: View; chat: Chat; show: (dialog: Dialog) => void }) {
  const [menu, setMenu] = useState<"chats" | "more">();
  const inside = chat.standing === "in";
  const name = (c: Chat) => c.name || `Chat of @${c.by}`;
  const faces = others(chat.members);
  const leave = async () => {
    const alone = !faces.length;
    const text = alone
      ? "Nobody else is in this chat. Your keys for it are deleted, so its messages can no longer be read."
      : `The others see that you left. Your keys for this chat are deleted, so this computer can no longer read it.${chat.owner ? " You own it, so nobody can be invited or removed afterwards." : ""}`;
    if (await ask(text, { title: `Leave ${name(chat)}`, kind: "warning", okLabel: "Leave" })) await act({ do: "leave", chat: chat.id }).catch(() => {});
  };
  return (
    <div className="git-bar">
      <Dropdown
        title="Chats"
        open={menu === "chats"}
        onToggle={(on) => setMenu(on ? "chats" : undefined)}
        items={[
          ...view.chats.map((c) => ({ label: name(c), hint: c.unread ? `${c.unread} new` : c === chat ? "open" : "", icon: icons.chat, run: () => showOne(c.id) })),
          "separator" as const,
          { label: "New Chat…", icon: icons.plus, run: () => show("new") },
        ]}
      >
        <span className="chat-name">{name(chat)}{view.chats.some((c) => c !== chat && c.unread) && <span className="elsewhere" />}{icons.down}</span>
      </Dropdown>
      {inside && chat.days > 0 && <button className="chat-icon chat-days" title={`Messages disappear ${lasts(chat.days)} after they are sent`} onClick={() => show("days")}>{clock}{lasts(chat.days)}</button>}
      <span className="git-gap" />
      {inside && (
        <button className="chat-icon chat-faces" title="People" aria-label={`People, ${chat.members.filter((m) => m.online).length} of ${chat.members.length} online`} onClick={() => show("members")}>
          {faces.length ? faces.slice(0, 4).map((m) => <Person key={m.id} member={m} />) : people}
          {faces.length > 4 && `+${faces.length - 4}`}
        </button>
      )}
      {inside && chat.owner && <button className="chat-icon" title="Invite" aria-label="Invite" onClick={() => show("invite")}>{icons.plus}</button>}
      <Dropdown
        title="More"
        align="right"
        open={menu === "more"}
        onToggle={(on) => setMenu(on ? "more" : undefined)}
        items={[
          { label: "Your Profile…", run: () => show("profile") },
          "separator" as const,
          ...(inside ? [{ label: "Disappearing Messages…", run: () => show("days") }] : []),
          { label: "Use on Another Computer…", run: () => show("other") },
          ...(inside ? ["separator" as const, { label: "Leave Chat…", run: () => void leave() }] : []),
        ]}
      >
        {dots}
      </Dropdown>
    </div>
  );
}

/** Someone invites this account. The chat's name is sealed until it is let in. */
function Asks({ invitation }: { invitation: Invitation }) {
  const { busy, problem, run } = useWork();
  const answer = (accept: boolean) => void run(() => act({ do: "answer", invitation, accept }));
  return (
    <div className="git-stopped">
      <span><b>@{invitation.by}</b> invites you to a chat <span className="hint">in {invitation.repo}</span>{problem && <span className="error-text"> {problem}</span>}</span>
      <button className="primary" disabled={busy} onClick={() => answer(true)}>{busy ? "Joining…" : "Join"}</button>
      <button disabled={busy} onClick={() => answer(false)}>Decline</button>
    </div>
  );
}

/** What happened with this account's other computers. */
function Computers({ view }: { view: View }) {
  const { busy, problem, run } = useWork();
  return (
    <>
      {view.asks?.digits && !view.asks.refused && (
        <div className="git-stopped">
          <span><b>{view.asks.computer}</b> wants your chats. Does it show this number?</span>
          <code className="chat-number">{view.asks.digits}</code>
          <button className="primary" disabled={busy} onClick={() => void run(() => act({ do: "giveChats" }))}>Yes, Same Number</button>
          <button disabled={busy} onClick={() => void run(() => act({ do: "refuseChats" }))}>No</button>
        </div>
      )}
      {view.asks?.refused && (
        <div className="git-stopped">
          <span>Nothing was sent. If <b>{view.asks.computer}</b> is not yours, someone else is signed in to your GitHub account.</span>
          <button className="primary" onClick={() => void openOutside("https://github.com/settings/sessions")}>Check My Account</button>
          <button disabled={busy} onClick={() => void run(() => act({ do: "refused" }))}>OK</button>
        </div>
      )}
      {view.added.length > 0 && (
        <div className="git-stopped">
          <span><b>{view.added.join(", ")}</b> now has your chats too.</span>
          <button className="primary" disabled={busy} onClick={() => void run(() => act({ do: "added" }))}>OK</button>
        </div>
      )}
      {view.elsewhere === "apart" && <div className="git-stopped"><span>You have chats on another computer that cannot come here, because this one began its own. Leave the ones here to get them.</span></div>}
      {problem && <span className="error-text">{problem}</span>}
    </>
  );
}

/** This account has chats, but not on this computer. */
function Elsewhere({ view }: { view: View }) {
  const { busy, problem, run } = useWork();
  const [file, setFile] = useState("");
  const alone = async () => {
    const text = "Your earlier chats cannot come to this computer afterwards, unless you leave those that you start here.";
    if (await ask(text, { title: "Start without your chats", kind: "warning", okLabel: "Start Without Them" })) await run(() => act({ do: "goApart" }));
  };
  return (
    <div className="center">
      {view.elsewhere === "found" ? (
        <>
          <span>You have chats on another computer.</span>
          <button className="primary" disabled={busy} onClick={() => void run(() => act({ do: "fetchMine" }))}>{busy ? "Asking…" : "Get Them Here"}</button>
        </>
      ) : view.elsewhere === "refused" ? (
        <>
          <span>Your other computer said that the number is not the same. Nothing was sent.</span>
          <button className="primary" disabled={busy} onClick={() => void run(() => act({ do: "fetchMine" }))}>Ask Again</button>
        </>
      ) : view.digits ? (
        <>
          <span>Check that your other computer shows this number, and confirm there.</span>
          <code className="chat-number">{view.digits}</code>
        </>
      ) : <span className="chat-empty">{lock}Open Brisa on a computer that has your chats. Both will show a number.</span>}
      <button onClick={() => void pickKeys().then((path) => path && setFile(path))}>Open Keys File…</button>
      <button disabled={busy} onClick={() => void alone()}>Start Without Them…</button>
      {problem && <span className="error-text">{problem}</span>}
      {file && <OpenKeys file={file} onClose={() => setFile("")} />}
    </div>
  );
}

function Nothing({ view, show }: { view: View; show: (dialog: Dialog) => void }) {
  const [login, setLogin] = useState<string | null>();
  useEffect(() => void githubStatus().then((s) => setLogin(s.login), () => setLogin(null)), []);
  // Before the invitations: joining as somebody new would keep the other chats away.
  if (view.elsewhere) return <Elsewhere view={view} />;
  if (view.invitations.length) return <div className="center">{view.invitations.map((i) => <Asks key={`${i.id} ${i.chat}`} invitation={i} />)}</div>;
  if (view.joining) return <div className="center">Joining…</div>;
  if (login === undefined) return null;
  return (
    <div className="center">
      {login ? (
        <>
          <span className="chat-empty">{lock}No chats yet. Someone can invite you as @{login}.</span>
          <button className="primary" onClick={() => show("new")}>New Chat…</button>
        </>
      ) : (
        <>
          <span>Sign in to GitHub to chat. Messages go through a private repository, encrypted.</span>
          <GithubAccount compact onChange={setLogin} />
        </>
      )}
    </div>
  );
}
