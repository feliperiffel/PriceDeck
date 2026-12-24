import { applyListOp, type ListOp } from '../src/shared/list.ts';
import type { ListItem } from '../src/shared/types.ts';
import { dragFrame, findGrip, turnFrame, type Rect } from '../src/shared/crop.ts';
import { emptyProduct, findProductProblem, toProduct } from '../src/web/draft.ts';
import { describe, expect, it } from 'vitest';
import { normalizeBarcode } from '../src/shared/barcode.ts';
import { parseQuantity } from '../src/shared/quantity.ts';

describe('normalizeBarcode', () => {
  it.each([
    ['5449000000996', '5449000000996'],
    ['5449 0000-00996', '5449000000996'],
    ['036000291452', '0036000291452'], // UPC-A
    ['96385074', '96385074'], // EAN-8
  ])('accepts %s', (input, expected) => expect(normalizeBarcode(input)).toBe(expected));

  it.each(['5010251789421', '123', '', 'abc', '54490000009960'])('rejects %s', (input) =>
    expect(normalizeBarcode(input)).toBeNull());
});

describe('parseQuantity', () => {
  it.each([
    ['100ml', 'ml', 100, 1],
    ['0.1L', 'ml', 100, 1],
    ['10 cl', 'ml', 100, 1],
    ['1,5 L', 'ml', 1500, 1],
    ['1.5 kg', 'g', 1500, 1],
    ['0,500 kg', 'g', 500, 1],
    ['1,125 L', 'ml', 1125, 1],
    ['1,000 ml', 'ml', 1000, 1],
    ['6 x 330ml', 'ml', 330, 6],
    ['24x330 ml', 'ml', 330, 24],
    ['1500 mg x 60', 'g', 1.5, 60],
    ['250 g e', 'g', 250, 1],
    ['330 ml (11.2 fl oz)', 'ml', 330, 1],
    ['12 pieces', 'un', 12, 1],
  ])('reads %s', (text, baseUnit, packageQty, packCount) =>
    expect(parseQuantity(text)).toEqual({ baseUnit, packageQty, packCount }));

  it.each([undefined, null, '', 'family size', '0 g', '500', '5 grapes'])('ignores %s', (text) =>
    expect(parseQuantity(text)).toBeNull());
});

describe('product form', () => {
  const draft = { ...emptyProduct('5449000000996', 'Coke'), amount: '330', unit: 'ml' as const, groupName: 'Cola', tags: ['cola'] };

  it('includes the tag and the barcode that were typed and not added', () => {
    const { product } = toProduct({ ...draft, tagText: 'Zero, cola', barcodeText: '4006381333931' }, draft);
    expect(product).toMatchObject({ tags: ['cola', 'zero'], barcodes: ['5449000000996', '4006381333931'], packageQty: 330 });
  });

  it('refuses a wrong barcode instead of ignoring it', () => {
    expect(findProductProblem(draft)).toBeNull();
    expect(findProductProblem({ ...draft, barcodeText: '123' })).toBe('barcode');
  });
});

describe('photo crop', () => {
  const frame = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
  const reach = { x: 0.1, y: 0.1 };
  const min = { x: 0.1, y: 0.1 };

  it('finds what the finger holds', () => {
    expect(findGrip(frame, { x: 0.15, y: 0.82 }, reach)).toEqual({ x: -1, y: 1 });
    expect(findGrip(frame, { x: 0.5, y: 0.2 }, reach)).toEqual({ x: 0, y: -1 });
    expect(findGrip(frame, { x: 0.5, y: 0.5 }, reach)).toEqual({ x: 0, y: 0 });
    expect(findGrip(frame, { x: 0.05, y: 0.5 }, reach)).toBeNull();
    // A small frame can still be moved by its middle.
    expect(findGrip({ x: 0.4, y: 0.4, width: 0.1, height: 0.1 }, { x: 0.45, y: 0.45 }, reach)).toEqual({ x: 0, y: 0 });
  });

  it('keeps the frame inside the photo and large enough', () => {
    const near = (actual: Rect, x: number, y: number, width: number, height: number) =>
      [actual.x, actual.y, actual.width, actual.height].forEach((value, index) => expect(value).toBeCloseTo([x, y, width, height][index]!));
    near(dragFrame(frame, { x: 0, y: 0 }, { x: 5, y: -5 }, min), 0.4, 0, 0.6, 0.6);
    near(dragFrame(frame, { x: -1, y: 0 }, { x: 5, y: 5 }, min), 0.7, 0.2, 0.1, 0.6);
    near(dragFrame(frame, { x: 1, y: 1 }, { x: 5, y: -5 }, min), 0.2, 0.2, 0.8, 0.1);
    near(turnFrame({ x: 0.1, y: 0.2, width: 0.3, height: 0.4 }), 0.4, 0.1, 0.4, 0.3);
  });
});

describe('list changes without a connection', () => {
  it('shows what the list will be', () => {
    const run = (...ops: ListOp[]) => ops.reduce(applyListOp, [] as ListItem[]).map((item) => (item.checked ? `(${item.name})` : item.name));
    const add = (name: string): ListOp => ({ type: 'add', name });
    expect(run(add('Milk'), add('MILK'), add('Pão'), { type: 'check', name: 'pao' })).toEqual(['Milk', '(Pão)']);
    expect(run(add('Milk'), { type: 'check', name: 'Milk' }, add('Milk'))).toEqual(['Milk']);
    expect(run(add('Milk'), add('Tea'), { type: 'check', name: 'Milk' }, { type: 'clear', names: ['Milk', 'Tea'] })).toEqual(['Tea']);
    expect(run(add('Milk'), { type: 'remove', name: 'Milk' }, { type: 'check', name: 'Milk' })).toEqual([]);
  });
});
