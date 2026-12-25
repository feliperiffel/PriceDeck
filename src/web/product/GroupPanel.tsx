import { useState } from 'react';
import { findGroup, newGroupName, suggestGroups } from '../../shared/groups.ts';
import { formatMoney, formatPpsu } from '../../shared/price.ts';
import { fold } from '../../shared/text.ts';
import type { Group, PriceView } from '../../shared/types.ts';
import { Panel } from '../components/Panel.tsx';
import { Picker } from '../components/Picker.tsx';
import { readQuantity, readTags, type ProductDraft } from '../draft.ts';
import { locale, t } from '../i18n.ts';
import { Prices, Status, type Message } from '../screens/parts.tsx';

/** The group and its best price. Tapping it shows the whole comparison without leaving the page. */
export function GroupSummary({ name, prices, productId, onProduct, onEdit }: {
  name: string;
  /** Best first. */
  prices: PriceView[];
  productId: string;
  onProduct: (id: string) => void;
  onEdit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const best = prices[0];
  return (
    <section>
      <button type="button" className="row summary" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="about">
          <strong className="name">{name}</strong>
          <small className="muted">{best ? `${best.storeName} · ${best.productName}` : t.noGroupPrices}</small>
        </span>
        {best && (
          <span className="side">
            <strong>{formatMoney(best.price, best.currency, locale)}</strong>
            <span className="good mono">{formatPpsu(best.ppsu, best.baseUnit, best.currency, locale)}</span>
          </span>
        )}
      </button>
      {open && (
        <>
          <Prices prices={prices} productId={productId} onProduct={onProduct} />
          <button type="button" className="link" onClick={onEdit}>{t.changeGroup}</button>
        </>
      )}
    </section>
  );
}

export function GroupEditor({ draft, initial, isSaved, groups, sourceGroup, invalid, busy, saving, message, onChoose, onSave, onCancel }: {
  draft: ProductDraft;
  initial: ProductDraft;
  isSaved: boolean;
  groups: Group[];
  /** The group in the PriceDeck of a friend, or empty. */
  sourceGroup: string;
  invalid: boolean;
  busy: boolean;
  saving: boolean;
  message: Message | undefined;
  onChoose: (name: string) => void;
  onSave: () => void;
  /** Absent for a new product, which is saved as a whole. */
  onCancel?: () => void;
}) {
  const product = { name: draft.name, tags: readTags(draft), baseUnit: readQuantity(draft)?.baseUnit ?? null };
  const suggested = suggestGroups(groups, product);
  const chosen = findGroup(groups, draft.groupName);
  const isClash = (group: Group) => clashes(group, draft, initial, isSaved);
  return (
    <Panel
      title={t.group}
      action={onCancel && (
        <>
          <button type="button" disabled={busy} onClick={onCancel}>{t.cancel}</button>
          <button type="button" className="primary" disabled={busy} onClick={onSave}>{saving ? t.saving : t.save}</button>
        </>
      )}
    >
      <Status message={message} />
      <Picker
        label={t.groupName}
        value={draft.groupName}
        options={[...new Set([...suggested, ...groups])].map((group) => ({
          id: group.id,
          name: group.name,
          disabled: isClash(group),
          detail: isClash(group) ? t.otherUnit : String(group.productCount),
        }))}
        newSuggestion={sourceGroup && !findGroup(groups, sourceGroup) ? sourceGroup : product.name && suggested.length === 0 ? newGroupName(product) : undefined}
        invalid={invalid || (chosen && isClash(chosen))}
        hint={chosen ? (isClash(chosen) ? t.unitClash : `${t.existingGroup}: ${chosen.productCount}`) : draft.groupName ? t.newGroup : t.groupHelp}
        onChange={onChoose}
      />
    </Panel>
  );
}

/** Only a group that already exists is proposed. A new one is always created by a person. */
export function proposeGroup(groups: Group[], draft: ProductDraft): string {
  const baseUnit = readQuantity(draft)?.baseUnit ?? null;
  // Before a person chooses, the draft holds the name used by a friend.
  const same = findGroup(groups, draft.groupName);
  if (same && (!same.baseUnit || !baseUnit || same.baseUnit === baseUnit)) return same.name;
  return suggestGroups(groups, { name: draft.name, tags: readTags(draft), baseUnit })[0]?.name ?? '';
}

/** True when other products in the group are measured in another unit. */
export function clashes(group: Group | undefined, draft: ProductDraft, initial: ProductDraft, isSaved: boolean): boolean {
  const unit = readQuantity(draft)?.baseUnit;
  if (!group || !unit || group.baseUnit === unit) return false;
  const isMember = isSaved && fold(initial.groupName) === fold(group.name);
  return group.productCount - (isMember ? 1 : 0) > 0;
}
