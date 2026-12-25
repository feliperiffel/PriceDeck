import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Friend, FriendList } from '../../shared/types.ts';
import { api, ApiError, friendFileUrl } from '../api.ts';
import { Panel } from '../components/Panel.tsx';
import { formatDate } from '../format.ts';
import { t } from '../i18n.ts';
import { uuid } from '../uuid.ts';
import { Field, Status, type Message } from './parts.tsx';

/** Exchanges products and prices with people who have their own PriceDeck. Exists only in the desktop layout. */
export function Friends({ active }: { active: boolean }) {
  const [list, setList] = useState<FriendList | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active) return;
    api.friends().then(setList, () => setMessage({ text: t.failed, ok: false }));
  }, [active]);

  /** Returns false when it failed. */
  const run = useCallback(async (action: () => Promise<string | null>): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ text, ok: true });
      return true;
    } catch (cause) {
      setMessage({ text: errorText(cause), ok: false });
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const change = (request: Promise<FriendList>) =>
    run(async () => {
      setList(await request);
      return null;
    });

  function receive(file: File) {
    void run(async () => {
      const receipt = await api.receiveFriendFile(file);
      setList(await api.friends());
      setChosen(receipt.friendId);
      return `${t.receivedFrom} ${receipt.friendName}: ${receipt.products} ${t.productsCount[receipt.products === 1 ? 0 : 1]}, ${receipt.prices} ${t.pricesCount[receipt.prices === 1 ? 0 : 1]}.`;
    });
  }

  const friend = list?.friends.find((entry) => entry.id === chosen);
  return (
    <>
      <div className="stack side-list">
        <Status message={message} />
        {list && <OwnCode code={list.code} />}
        <Panel title={t.tabs.friends} action={<button type="button" disabled={!list} onClick={() => setChosen('new')}>+ {t.newFriend}</button>}>
          {list?.friends.length === 0 && <small className="muted">{t.noFriends}</small>}
          {list?.friends.map((entry) => (
            <button type="button" key={entry.id} className="menu-item" aria-current={entry.id === chosen || undefined} onClick={() => setChosen(entry.id)}>
              {entry.name}
              <span className={entry.isVerified ? 'muted' : 'warn'}>{entry.isVerified ? entry.products : t.toVerify}</span>
            </button>
          ))}
        </Panel>
        <Panel title={t.receiveFile}>
          <small className="muted">{t.receiveHelp}</small>
          <input
            type="file"
            accept=".pdshare"
            aria-label={t.receiveFile}
            disabled={busy || !list}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared, so the same file can be chosen again.
              event.target.value = '';
              if (file) receive(file);
            }}
          />
        </Panel>
      </div>
      <div className="detail">
        {chosen === 'new' ? (
          <NewFriend
            busy={busy}
            onCancel={() => setChosen(null)}
            onAdd={async (name, code) => {
              const id = uuid();
              if (await change(api.addFriend(id, name, code))) setChosen(id);
            }}
          />
        ) : friend ? (
          <FriendDetails
            key={friend.id}
            friend={friend}
            busy={busy}
            onChange={(values) => void change(api.changeFriend(friend.id, values))}
            onRemove={() => {
              if (window.confirm(`${t.removeFriendConfirm}\n${friend.name}`)) void change(api.removeFriend(friend.id));
            }}
          />
        ) : <p className="muted">{t.friendsIntro}</p>}
      </div>
    </>
  );
}

function OwnCode({ code }: { code: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // Without HTTPS only the older way works.
      field.current?.select();
      setCopied(document.execCommand('copy'));
    }
  }

  return (
    <Panel title={t.yourCode} action={<button type="button" onClick={copy}>{copied ? t.codeCopied : t.copyCode}</button>}>
      <textarea ref={field} className="mono" readOnly rows={3} aria-label={t.yourCode} value={code} onFocus={(event) => event.target.select()} />
      <small className="muted">{t.yourCodeHelp}</small>
    </Panel>
  );
}

function NewFriend({ busy, onAdd, onCancel }: { busy: boolean; onAdd: (name: string, code: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    onAdd(name.trim(), code);
  }
  return (
    <form onSubmit={submit}>
      <Panel
        title={t.newFriend}
        action={
          <>
            <button type="button" disabled={busy} onClick={onCancel}>{t.cancel}</button>
            <button className="primary" disabled={busy || !name.trim() || !code.trim()}>{t.save}</button>
          </>
        }
      >
        <Field label={t.name}>
          <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t.friendCode}>
          <textarea className="mono" rows={3} maxLength={500} spellCheck={false} value={code} onChange={(event) => setCode(event.target.value)} />
        </Field>
        <small className="muted">{t.friendCodeHelp}</small>
      </Panel>
    </form>
  );
}

function FriendDetails({ friend, busy, onChange, onRemove }: {
  friend: Friend;
  busy: boolean;
  onChange: (values: { isVerified?: boolean; showPrices?: boolean }) => void;
  onRemove: () => void;
}) {
  return (
    <div className="stack">
      <Panel title={friend.name}>
        <h3>{t.compareNumbers}</h3>
        <p className="safety mono">{friend.safetyNumber}</p>
        <small className="muted">{t.compareHelp}</small>
        {friend.isVerified ? <p className="good">✓ {t.verified}</p> : (
          <button type="button" className="primary" disabled={busy} onClick={() => onChange({ isVerified: true })}>{t.numbersMatch}</button>
        )}
      </Panel>
      {friend.isVerified && (
        <>
          <Panel title={t.sendToFriend}>
            <p>{t.whatGoes}</p>
            <p className="muted">{t.whatStays}</p>
            <a className="button" href={friendFileUrl(friend.id)} download>{t.createFile}</a>
            <small className="muted">{t.createFileHelp}</small>
          </Panel>
          <Panel title={t.fromFriend}>
            {friend.receivedAt
              ? <p>{friend.products} {t.productsCount[friend.products === 1 ? 0 : 1]} · {formatDate(friend.receivedAt)}</p>
              : <p className="muted">{t.nothingReceived}</p>}
            <label className="check">
              <input type="checkbox" checked={friend.showPrices} disabled={busy} onChange={(event) => onChange({ showPrices: event.target.checked })} />
              {t.showFriendPrices}
            </label>
            <small className="muted">{t.fromFriendHelp}</small>
          </Panel>
        </>
      )}
      <button type="button" className="danger-text" disabled={busy} onClick={onRemove}>{t.removeFriend}</button>
    </div>
  );
}

function errorText(cause: unknown): string {
  if (!(cause instanceof ApiError)) return t.failed;
  if (cause.status === 413) return t.friendErrors.BAD_FILE;
  const errors: Record<string, string> = t.friendErrors;
  return (cause.code && errors[cause.code]) || t.failed;
}
