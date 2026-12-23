import { useState, type ReactNode } from 'react';

export function Thumb({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? <img className="thumb" src={url} alt="" onError={() => setFailed(true)} /> : <span className="thumb" aria-hidden="true" />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export interface Message {
  text: string;
  ok: boolean;
}

export function Status({ message }: { message: Message | null | undefined }) {
  return <div role="status">{message && <p className={message.ok ? 'good' : 'warn'}>{message.text}</p>}</div>;
}
