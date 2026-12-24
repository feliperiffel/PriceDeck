import type { FormEvent } from 'react';
import { Panel } from '../components/Panel.tsx';
import { RatingInput } from '../components/RatingInput.tsx';
import { t } from '../i18n.ts';
import { Field, Status, type Message } from '../screens/parts.tsx';

export function RatingPanel({ rating, note, busy, sending, message, onRating, onNote, onSend }: {
  rating: number | null;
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
    <Panel title={t.rating}>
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
    </Panel>
  );
}
