import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { fold } from '../../shared/text.ts';
import { t } from '../i18n.ts';
import { Icon } from './Icon.tsx';

export interface Option {
  id: string;
  name: string;
  detail?: string;
  /** Shown but not selectable. detail says why. */
  disabled?: boolean;
}

interface Props {
  label: string;
  /** The chosen name, or an empty string. It may be new, when the person created it. */
  value: string;
  /** Most likely first. */
  options: Option[];
  onChange: (name: string) => void;
  /** Offered as a new entry before anything is typed. */
  newSuggestion?: string;
  invalid?: boolean;
  /** Shown below while the list is closed. */
  hint?: ReactNode;
}

/** Search first, and create only what does not exist. Used for groups and stores. */
export function Picker({ label, value, options, onChange, newSuggestion, invalid, hint }: Props) {
  const [open, setOpen] = useState(false);
  /** Text being typed. Null while the field shows the chosen value. */
  const [typed, setTyped] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const text = typed?.trim() ?? '';
  const words = fold(text).split(/\s+/).filter(Boolean);
  const matching = options.filter((option) => words.every((word) => fold(option.name).includes(word)));
  const exact = options.find((option) => fold(option.name) === fold(text));
  const candidate = typed === null ? (value ? '' : (newSuggestion ?? '')) : text;
  const newName = candidate && !options.some((option) => fold(option.name) === fold(candidate)) ? candidate : null;

  function type(next: string) {
    setTyped(next);
    setOpen(true);
    const same = options.find((option) => !option.disabled && fold(option.name) === fold(next));
    onChange(same?.name ?? '');
  }

  function choose(name: string) {
    setTyped(null);
    setOpen(false);
    onChange(name);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') setOpen(false);
    if (event.key !== 'Enter') return;
    // Enter chooses here instead of sending the form.
    event.preventDefault();
    if (!open) return setOpen(true);
    const first = (exact && !exact.disabled ? exact : matching.find((option) => !option.disabled))?.name ?? newName;
    if (text && first) choose(first);
  }

  return (
    <div
      className="field"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setOpen(false);
        // An exact name was already chosen while typing.
        if (value || !text) setTyped(null);
      }}
    >
      <span>{label}</span>
      <div className="with-button">
        <input
          ref={input}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          autoComplete="off"
          value={typed ?? value}
          placeholder={t.searchOrCreate}
          onFocus={(event) => {
            event.target.select();
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onChange={(event) => type(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="square"
          aria-label={`${t.find}: ${label}`}
          // Keeps the focus, and the keyboard, where they are.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) return setOpen(false);
            setOpen(true);
            input.current?.focus();
          }}
        >
          <Icon name="search" />
        </button>
      </div>
      {open ? (
        <ul id={listId} className="options" role="listbox" aria-label={label} onMouseDown={(event) => event.preventDefault()}>
          {matching.map((option) => (
            <li key={option.id} role="presentation">
              <button type="button" role="option" aria-selected={option.name === value} disabled={option.disabled} onClick={() => choose(option.name)}>
                <span>{option.name}</span>
                {option.detail && <small className="muted">{option.detail}</small>}
              </button>
            </li>
          ))}
          {newName && (
            <li role="presentation">
              <button type="button" role="option" aria-selected={false} className="create" onClick={() => choose(newName)}>
                <span>+ {t.createNew} “{newName}”</span>
              </button>
            </li>
          )}
          {matching.length === 0 && !newName && <li className="muted">{t.typeToCreate}</li>}
        </ul>
      ) : text && !value ? (
        <small className="warn">{t.chooseOrCreate}</small>
      ) : (
        hint && <small className="muted">{hint}</small>
      )}
    </div>
  );
}
