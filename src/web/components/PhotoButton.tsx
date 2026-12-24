import { useRef, useState } from 'react';
import { photoUrl } from '../database.ts';
import { useDesktop } from '../desktop.ts';
import { t } from '../i18n.ts';
import { Icon } from './Icon.tsx';
import { PhotoEditor } from './PhotoEditor.tsx';

interface Props {
  url: string | null;
  /** Receives the photo after it is cropped. Returns false when it could not be saved. */
  onPhoto: (jpeg: Blob) => Promise<boolean>;
}

/** The square with the product photo. Without a photo it opens the camera, otherwise it asks first. */
export function PhotoButton({ url, onPhoto }: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [file, setFile] = useState<Blob | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const desktop = useDesktop();
  const hasPhoto = !!url && url !== failedUrl;
  // Browsers do not let a page edit images from other sites. The ones from the sources are copied after saving.
  const isOurs = !!url?.startsWith('api/photos/');

  async function editCurrent() {
    dialog.current?.close();
    try {
      const response = await fetch(photoUrl(url!));
      // An answer that is not a photo is reported by the editor.
      setFile(await response.blob());
    } catch {
      setFile(new Blob());
    }
  }

  return (
    <>
      <button
        type="button"
        className="thumb photo-button"
        aria-label={hasPhoto ? t.changePhoto : t.addPhoto}
        onClick={() => (hasPhoto ? dialog.current?.showModal() : input.current?.click())}
      >
        {hasPhoto ? <img src={photoUrl(url)} alt="" onError={() => setFailedUrl(url)} /> : <Icon name="camera" size={36} />}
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
          const chosen = event.target.files?.[0];
          event.target.value = '';
          if (chosen) setFile(chosen);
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
          {isOurs && <button type="button" onClick={editCurrent}>{t.cropCurrent}</button>}
        </div>
      </dialog>
      {file && (
        <PhotoEditor
          file={file}
          onCancel={() => setFile(null)}
          onDone={async (jpeg) => {
            const saved = await onPhoto(jpeg);
            if (saved) setFile(null);
            return saved;
          }}
        />
      )}
    </>
  );
}
