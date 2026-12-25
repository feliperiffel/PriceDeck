import { expect, test } from 'vitest';
import { scrollNeeded } from '../src/web/keyboard.ts';

const visible = { top: 0, bottom: 400 };

test('a visible field does not move the page', () => {
  expect(scrollNeeded({ top: 100, bottom: 180 }, visible)).toBe(0);
});

test('a field under the keyboard goes just above it', () => {
  expect(scrollNeeded({ top: 500, bottom: 580 }, visible)).toBe(192);
});

test('a field above the visible part comes down', () => {
  expect(scrollNeeded({ top: -50, bottom: 30 }, visible)).toBe(-62);
});

test('what does not fit is shown from its top', () => {
  expect(scrollNeeded({ top: 300, bottom: 900 }, visible)).toBe(288);
  expect(scrollNeeded({ top: 12, bottom: 900 }, visible)).toBe(0);
});
