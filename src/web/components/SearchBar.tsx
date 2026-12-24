import { useState, type FormEvent } from 'react';
import { normalizeBarcode } from '../../shared/barcode.ts';
import { t } from '../i18n.ts';
import { Icon } from './Icon.tsx';
import { ScanButton } from './ScanButton.tsx';

/** Digits long enough to be a barcode, complete or not. */
export function looksLikeBarcode(text: string): boolean {
  return /^[\d\s-]{6,}$/.test(text.trim());
}

interface Props {
  text: string;
  onText: (text: string) => void;
  /** Called with a name when the search is sent. */
  onSearch: (text: string) => void;
  /** Called with a valid barcode, typed or read by the camera. */
  onBarcode: (barcode: string) => void;
  active: boolean;
  startRequest?: number;
}

/** Text field, search button and barcode button, the same on every screen that finds products. */
export function SearchBar({ text, onText, onSearch, onBarcode, active, startRequest }: Props) {
  const [invalid, setInvalid] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const barcode = normalizeBarcode(text.trim());
    if (barcode) return onBarcode(barcode);
    if (looksLikeBarcode(text)) return setInvalid(true);
    onSearch(text.trim());
  }

  return (
    <div className="stack">
      <form className="search-bar" onSubmit={submit} role="search">
        <input
          type="search"
          value={text}
          onChange={(event) => {
            setInvalid(false);
            onText(event.target.value);
          }}
          autoComplete="off"
          enterKeyHint="search"
          aria-label={t.searchPlaceholder}
          aria-invalid={invalid}
          placeholder={t.searchPlaceholder}
        />
        <button className="square" aria-label={t.find}><Icon name="search" /></button>
        <ScanButton
          active={active}
          startRequest={startRequest}
          onBarcode={(barcode) => {
            setInvalid(false);
            onBarcode(barcode);
          }}
        />
      </form>
      {invalid && <p className="warn" role="alert">{t.invalid}</p>}
    </div>
  );
}
