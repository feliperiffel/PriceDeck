/** Returns the canonical EAN-13/EAN-8 form, or null when the code is not valid. */
export function normalizeBarcode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(digits)) return null;
  if (!hasValidCheckDigit(digits)) return null;
  return digits.length === 12 ? `0${digits}` : digits; // UPC-A is EAN-13 with a leading zero
}

function hasValidCheckDigit(digits: string): boolean {
  const values = [...digits].map(Number);
  const check = values.pop()!;
  const sum = values.reverse().reduce((acc, value, i) => acc + value * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
