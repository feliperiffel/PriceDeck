import type { ReactNode } from 'react';
import { normalizeBarcode } from '../../shared/barcode.ts';
import { Chips } from '../components/Chips.tsx';
import { AddToListButton } from '../components/ListButton.tsx';
import { Panel } from '../components/Panel.tsx';
import { PhotoButton } from '../components/PhotoButton.tsx';
import { ScanButton } from '../components/ScanButton.tsx';
import { readTags, UNITS, type ProductDraft, type ProductProblem, type UnitName } from '../draft.ts';
import { locale, t } from '../i18n.ts';
import { Field, Score, Status, Thumb, type Message } from '../screens/parts.tsx';

interface Props {
  draft: ProductDraft;
  editing: boolean;
  rating: { average: number | null; count: number };
  active: boolean;
  busy: boolean;
  saving: boolean;
  problem: ProductProblem | null;
  message: Message | undefined;
  /** Notices about the data, shown above the fields. */
  children?: ReactNode;
  onChange: (values: Partial<ProductDraft>) => void;
  onBarcode: (barcode: string) => void;
  onPhoto: (jpeg: Blob) => Promise<boolean>;
  hideAddToList: boolean | undefined;
  onEdit: () => void;
  onSave: () => void;
  /** Absent for a new product. */
  onCancel?: () => void;
}

export function ProductPanel(props: Props) {
  const { draft, editing, rating, busy, saving, message, children, hideAddToList, onEdit, onSave, onCancel } = props;
  return (
    <Panel
      title={t.product}
      action={
        editing ? (
          <>
            {onCancel && <button type="button" disabled={busy} onClick={onCancel}>{t.cancel}</button>}
            <button type="button" className="primary" disabled={busy} onClick={onSave}>{saving ? t.saving : t.save}</button>
          </>
        ) : (
          <>
            {!hideAddToList && <AddToListButton group={draft.groupName} />}
            <button type="button" disabled={busy} onClick={onEdit}>{t.edit}</button>
          </>
        )
      }
    >
      <Status message={message} />
      {children}
      {editing ? <Fields {...props} /> : (
        <>
          <div className="product">
            <Thumb key={draft.imageUrl} url={draft.imageUrl} />
            <div>
              <strong className="name">{draft.name}</strong>
              <span className="facts">
                <Score average={rating.average} count={rating.count} />
                <span className="muted">{draft.brand}</span>
              </span>
              {draft.barcodes.map((barcode) => <span className="mono muted" key={barcode}>{barcode}</span>)}
            </div>
          </div>
          <Amounts draft={draft} />
          <Chips values={draft.tags} />
        </>
      )}
    </Panel>
  );
}

function Amounts({ draft }: { draft: ProductDraft }) {
  const facts = draft.soldByWeight
    ? [[t.amount, t.byWeight], [t.unit, draft.unit]]
    : [[t.packs, draft.packs], [t.amount, Number(draft.amount).toLocaleString(locale, { maximumFractionDigits: 3 })], [t.unit, draft.unit]];
  return (
    <div className="columns">
      {facts.map(([label, value]) => <div key={label}><small className="muted">{label}</small><span>{value}</span></div>)}
    </div>
  );
}

function Fields({ draft, active, problem, onChange, onBarcode, onPhoto }: Props) {
  const invalid = (field: ProductProblem) => problem === field || undefined;
  const typedBarcode = draft.barcodeText.trim();

  function addTyped() {
    const barcode = normalizeBarcode(typedBarcode);
    if (barcode) onBarcode(barcode);
  }

  function addTags() {
    onChange({ tags: readTags(draft), tagText: '' });
  }

  function changeSoldByWeight(soldByWeight: boolean) {
    if (!soldByWeight) return onChange({ soldByWeight, amount: '', packs: '1' });
    onChange({ soldByWeight, ...(UNITS[draft.unit][0] !== 'ml' && { unit: 'kg' as const }) });
  }

  return (
    <>
      <div className="product">
        <PhotoButton url={draft.imageUrl} onPhoto={onPhoto} />
        <div className="with-button">
          <input
            className="mono"
            inputMode="numeric"
            autoComplete="off"
            aria-label={t.barcode}
            placeholder={t.barcode}
            aria-invalid={invalid('barcode')}
            value={draft.barcodeText}
            onChange={(event) => onChange({ barcodeText: event.target.value })}
            onBlur={addTyped}
            onKeyDown={(event) => event.key === 'Enter' && addTyped()}
          />
          <ScanButton active={active} onBarcode={onBarcode} />
        </div>
      </div>
      <Chips mono values={draft.barcodes} onRemove={(barcode) => onChange({ barcodes: draft.barcodes.filter((entry) => entry !== barcode) })} />
      <Field label={t.name}>
        <input value={draft.name} aria-invalid={invalid('name')} onChange={(event) => onChange({ name: event.target.value })} />
      </Field>
      <Field label={t.brand}>
        <input value={draft.brand} onChange={(event) => onChange({ brand: event.target.value })} />
      </Field>
      {!draft.soldByWeight && (
        <div className="actions">
          <Field label={t.packs}>
            <input inputMode="numeric" value={draft.packs} aria-invalid={invalid('quantity')} onChange={(event) => onChange({ packs: event.target.value })} />
          </Field>
          <Field label={t.amount}>
            <input inputMode="decimal" value={draft.amount} aria-invalid={invalid('quantity')} onChange={(event) => onChange({ amount: event.target.value })} />
          </Field>
          <Field label={t.unit}>
            <select value={draft.unit} onChange={(event) => onChange({ unit: event.target.value as UnitName })}>
              {Object.keys(UNITS).map((unit) => <option key={unit}>{unit}</option>)}
            </select>
          </Field>
        </div>
      )}
      <label className="check">
        <input type="checkbox" checked={draft.soldByWeight} onChange={(event) => changeSoldByWeight(event.target.checked)} />
        {t.soldByWeight}
      </label>
      <div className="with-button">
        <Field label={t.tags}>
          <input
            value={draft.tagText}
            autoCapitalize="none"
            onChange={(event) => onChange({ tagText: event.target.value })}
            onKeyDown={(event) => event.key === 'Enter' && addTags()}
          />
        </Field>
        <button type="button" onClick={addTags}>{t.add}</button>
      </div>
      <Chips values={draft.tags} onRemove={(tag) => onChange({ tags: draft.tags.filter((entry) => entry !== tag) })} />
    </>
  );
}
