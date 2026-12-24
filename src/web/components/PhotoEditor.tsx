import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { dragFrame, findGrip, turnFrame, WHOLE, type Grip, type Rect } from '../../shared/crop.ts';
import { t } from '../i18n.ts';
import { cropPhoto, loadPhoto, turnPhoto } from '../photo.ts';

/** In pixels on the screen. */
const REACH = 32;
const SMALLEST = 48;

/** Crops and turns a photo before it is used. It starts with the whole photo selected. */
export function PhotoEditor({ file, onDone, onCancel }: {
  file: Blob;
  /** Returns false when the photo could not be saved: the editor stays open to try again. */
  onDone: (jpeg: Blob) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [frame, setFrame] = useState<Rect>(WHOLE);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; grip: Grip; frame: Rect; x: number; y: number } | null>(null);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    let current = true;
    loadPhoto(file).then(
      (loaded) => current && setPhoto(loaded),
      () => current && setProblem(t.photoUnreadable),
    );
    return () => {
      current = false;
    };
  }, [file]);

  useEffect(() => {
    if (photo) picture.current?.replaceChildren(photo);
  }, [photo]);

  /** Position in fractions of the photo. */
  function locate(event: PointerEvent) {
    const box = area.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height, box };
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (saving || drag.current || !area.current) return;
    const { x, y, box } = locate(event);
    const grip = findGrip(frame, { x, y }, { x: REACH / box.width, y: REACH / box.height });
    if (!grip) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, grip, frame, x, y };
  }

  function move(event: PointerEvent) {
    const from = drag.current;
    if (from?.pointer !== event.pointerId) return;
    const { x, y, box } = locate(event);
    setFrame(dragFrame(from.frame, from.grip, { x: x - from.x, y: y - from.y }, { x: SMALLEST / box.width, y: SMALLEST / box.height }));
  }

  function stop(event: PointerEvent) {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  }

  function turn() {
    setPhoto(turnPhoto(photo!));
    setFrame(turnFrame(frame));
  }

  async function finish() {
    setSaving(true);
    setProblem(null);
    const saved = await cropPhoto(photo!, frame).then(onDone, () => false);
    // When it worked, the editor was already closed.
    if (saved) return;
    setProblem(t.photoFailed);
    setSaving(false);
  }

  const percent = (value: number) => `${value * 100}%`;
  const position = { left: percent(frame.x), top: percent(frame.y), width: percent(frame.width), height: percent(frame.height) };
  return (
    <dialog
      ref={dialog}
      className="photo-editor"
      aria-label={t.cropPhoto}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
    >
      <div className="stack">
        <div className="with-icon">
          <p>{t.cropPhoto}</p>
          <button type="button" disabled={!photo || saving} onClick={turn}>↻ {t.turnPhoto}</button>
        </div>
        {photo && (
          <div className="crop-stage" onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop}>
            <div ref={area} className="crop-area" style={{ aspectRatio: `${photo.width} / ${photo.height}`, width: `min(100%, calc(56vh * ${photo.width / photo.height}))` }}>
              <div ref={picture} />
              <div className="crop-shade"><div style={position} /></div>
              <div className="crop-frame" style={position}><i /><i /><i /><i /></div>
            </div>
          </div>
        )}
        {!photo && !problem && <small className="muted" role="status">{t.loading}</small>}
        {problem && <small className="warn" role="alert">{problem}</small>}
        <div className="actions">
          <button type="button" disabled={saving} onClick={onCancel}>{t.cancel}</button>
          <button type="button" className="primary" disabled={!photo || saving} onClick={finish}>{saving ? t.saving : t.usePhotoNow}</button>
        </div>
      </div>
    </dialog>
  );
}
