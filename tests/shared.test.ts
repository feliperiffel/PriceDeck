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
