import { t } from '../i18n.ts';

/** A list of short texts. With onRemove, tapping one removes it. */
export function Chips({ values, onRemove, mono }: { values: string[]; onRemove?: (value: string) => void; mono?: boolean }) {
  if (values.length === 0) return null;
  return (
    <div className={mono ? 'tags mono' : 'tags'}>
      {values.map((value) =>
        onRemove ? (
          <button type="button" key={value} aria-label={`${t.remove}: ${value}`} onClick={() => onRemove(value)}>
            {value} <span aria-hidden="true">×</span>
          </button>
        ) : (
          <span key={value}>{value}</span>
        ),
      )}
    </div>
  );
}
