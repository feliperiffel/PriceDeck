import { useRef, useState } from 'react';
import { useDesktop } from '../desktop.ts';
import { t } from '../i18n.ts';
import { Icon } from './Icon.tsx';

/** The square with the product photo. Without a photo it opens the camera, otherwise it asks first. */
export function PhotoButton({ url, busy, onPhoto }: { url: string | null; busy: boolean; onPhoto: (file: File) => void }) {
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const desktop = useDesktop();
  const hasPhoto = !!url && !failed;

  return (
    <>
      <button
        type="button"
        className="thumb photo-button"
        aria-label={hasPhoto ? t.changePhoto : t.addPhoto}
        aria-busy={busy}
        disabled={busy}
        onClick={() => (hasPhoto ? dialog.current?.showModal() : input.current?.click())}
      >
        {hasPhoto ? <img src={url} alt="" onError={() => setFailed(true)} /> : <Icon name="camera" size={36} />}
      </button>
      <input
        ref={input}
        className="hidden-input"
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onPhoto(file);
        }}
      />
      <dialog ref={dialog} aria-label={t.changePhoto} onClick={(event) => event.target === dialog.current && dialog.current.close()}>
        <div className="stack">
          <p>{desktop ? t.chooseNewPhoto : t.takeNewPhoto}</p>
          <div className="actions">
            <button type="button" onClick={() => dialog.current?.close()}>{t.cancel}</button>
            {/* The camera only opens from a tap, so this button opens it itself. */}
            <button
              type="button"
              className="primary"
              onClick={() => {
                dialog.current?.close();
                input.current?.click();
              }}
            >
              {t.ok}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
