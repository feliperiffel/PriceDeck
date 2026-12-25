import { useState, type RefObject } from 'react';
import { fold } from '../../shared/text.ts';
import { GroupForm } from '../components/GroupForm.tsx';
import { Icon } from '../components/Icon.tsx';
import { Card } from '../components/ProductCard.tsx';
import { t } from '../i18n.ts';
import type { BaseProps } from './Browser.tsx';
import { Status } from './parts.tsx';

/** Every group, to register, change and look at. */
export function Groups({ lists, current, unsaved, onOpen }: BaseProps & { unsaved: RefObject<boolean> }) {
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const words = fold(text).split(/\s+/).filter(Boolean);
  const shown = lists.groups?.filter((group) => words.every((word) => fold(`${group.name} ${group.description ?? ''}`).includes(word)));

  return (
    <>
      {adding ? (
        <GroupForm
          group={null}
          unsaved={unsaved}
          onCancel={() => setAdding(false)}
          onSaved={(group) => {
            setAdding(false);
            void lists.reload();
            onOpen({ kind: 'group', id: group.id });
          }}
        />
      ) : (
        <button type="button" className="primary" onClick={() => setAdding(true)}>+ {t.newGroupTitle}</button>
      )}
      <input type="search" value={text} autoComplete="off" aria-label={t.searchGroups} placeholder={t.searchGroups} onChange={(event) => setText(event.target.value)} />
      <Status message={lists.failed ? { text: t.failed, ok: false } : null} />
      {!shown && !lists.failed && <p className="muted" role="status">{t.loading}</p>}
      {shown?.length === 0 && <p className="muted">{t.noGroups}</p>}
      <ul className="cards">
        {shown?.map((group) => (
          <li key={group.id}>
            <Card
              imageUrl={group.imageUrl}
              icon={group.imageUrl ? undefined : <Icon name="compare" size={36} />}
              title={group.name}
              current={current?.id === group.id}
              onOpen={() => onOpen({ kind: 'group', id: group.id })}
            >
              <small className="group-name">{group.productCount} {t.products[group.productCount === 1 ? 0 : 1]}</small>
              {group.description && <small className="note">{group.description}</small>}
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
