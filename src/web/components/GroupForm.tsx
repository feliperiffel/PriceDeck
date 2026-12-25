import { useEffect, useState, type FormEvent, type RefObject } from 'react';
import type { GroupFields, GroupView } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { Field, Status } from '../screens/parts.tsx';
import { uuid } from '../uuid.ts';
import { Panel } from './Panel.tsx';
import { PhotoButton } from './PhotoButton.tsx';

const EMPTY: GroupFields = { name: '', description: null, imageUrl: null };

/** Registers a group, or changes one. */
export function GroupForm({ group, unsaved, onSaved, onDeleted, onCancel }: {
  /** Null for a new one. */
  group: GroupView | null;
  /** Kept up to date with whether something typed was not saved. */
  unsaved: RefObject<boolean>;
  onSaved: (group: GroupView) => void;
  onDeleted?: () => void;
  onCancel: () => void;
}) {
  const initial = group ?? EMPTY;
  const [id] = useState(() => group?.id ?? uuid());
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description ?? '');
  const [imageUrl, setImageUrl] = useState(initial.imageUrl);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const typed = name !== initial.name || description !== (initial.description ?? '') || imageUrl !== initial.imageUrl;

  useEffect(() => {
    unsaved.current = typed;
  });
  useEffect(() => () => {
    unsaved.current = false;
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : null;
      setProblem(code === 'GROUP_EXISTS' ? t.groupExists : code === 'GROUP_IN_USE' ? t.groupInUse : t.notSaved);
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setProblem(t.problems.name);
    void run(async () => {
      const saved = await api.saveGroup(id, { name: name.trim(), description: description.trim() || null, imageUrl });
      unsaved.current = false;
      onSaved(saved);
    });
  }

  return (
    <form onSubmit={save} noValidate>
      <Panel
        title={group ? t.editGroup : t.newGroupTitle}
        action={
          <>
            <button type="button" disabled={busy} onClick={onCancel}>{t.cancel}</button>
            <button className="primary" disabled={busy}>{busy ? t.saving : t.save}</button>
          </>
        }
      >
        <Status message={problem ? { text: problem, ok: false } : null} />
        <div className="product">
          <PhotoButton
            url={imageUrl}
            onPhoto={async (jpeg) => {
              try {
                setImageUrl(await api.addPhoto(id, jpeg));
                return true;
              } catch {
                return false;
              }
            }}
          />
          <Field label={t.name}>
            <input value={name} maxLength={200} autoComplete="off" onChange={(event) => setName(event.target.value)} />
          </Field>
        </div>
        {imageUrl && <button type="button" className="link" onClick={() => setImageUrl(null)}>{t.removePhoto}</button>}
        <Field label={t.description}>
          <textarea className="text" rows={3} maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        {group && onDeleted && (
          group.productCount === 0 ? (
            <button
              type="button"
              className="danger-text"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`${t.deleteGroupConfirm}\n${group.name}`)) return;
                void run(async () => {
                  await api.deleteGroup(id);
                  unsaved.current = false;
                  onDeleted();
                });
              }}
            >
              {t.deleteGroup}
            </button>
          ) : <small className="muted">{t.groupInUse}</small>
        )}
      </Panel>
    </form>
  );
}
