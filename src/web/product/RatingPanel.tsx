import { useState, type FormEvent } from 'react';
import type { RatingEntry } from '../../shared/types.ts';
import { Panel } from '../components/Panel.tsx';
import { RatingInput } from '../components/RatingInput.tsx';
import { formatDate } from '../format.ts';
import { t } from '../i18n.ts';
import { Field, Score, Status, type Message } from '../screens/parts.tsx';

/** Shown without asking. The others open with a button. */
const RECENT_RATINGS = 3;

export function RatingPanel({ rating, average, history, note, busy, sending, message, onRating, onNote, onSend }: {
  /** Being given now. */
  rating: number | null;
  /** Of the latest rating of each person. */
  average: number | null;
  /** Newest first. */
  history: RatingEntry[];
  note: string;
  busy: boolean;
  sending: boolean;
  message: Message | undefined;
  onRating: (rating: number | null) => void;
  onNote: (note: string) => void;
  onSend: () => void;
}) {
  function submit(event: FormEvent) {
    event.preventDefault();
    onSend();
  }

  return (
    <Panel title={t.rating} action={<Score average={average} count={history.filter((entry) => entry.isCurrent).length} />}>
      <form className="stack" onSubmit={submit} noValidate>
        <RatingInput value={rating} onChange={onRating} />
        <div className="with-button">
          <Field label={t.comment}>
            <input value={note} maxLength={1000} autoComplete="off" enterKeyHint="send" onChange={(event) => onNote(event.target.value)} />
          </Field>
          <button className="primary" disabled={busy}>{sending ? t.saving : t.add}</button>
        </div>
        <Status message={message} />
      </form>
      <RatingHistory history={history} />
    </Panel>
  );
}

function RatingHistory({ history }: { history: RatingEntry[] }) {
  const [all, setAll] = useState(false);
  if (history.length === 0) return null;
  return (
    <div>
      <ul className="entries">
        {(all ? history : history.slice(0, RECENT_RATINGS)).map((entry) => (
          <li key={entry.id} className={entry.isCurrent ? 'price-row' : 'price-row past'}>
            <span>
              {entry.userName}
              <small className="muted">{formatDate(entry.recordedAt)}{!entry.isCurrent && ` · ${t.pastRating}`}</small>
              {entry.note && <small className="note">“{entry.note}”</small>}
            </span>
            <span className="amounts"><Score average={entry.rating} /></span>
          </li>
        ))}
      </ul>
      {!all && history.length > RECENT_RATINGS && (
        <button type="button" className="link" onClick={() => setAll(true)}>{t.showAll} ({history.length})</button>
      )}
    </div>
  );
}
