const PATHS = {
  search: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM16 16l5 5',
  barcode: 'M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M7 8v8M10.300 8v8M13.700 8v8M17 8v8',
  camera: 'M3 8a2 2 0 0 1 2-2h2.500L9 4h6l1.500 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM15.500 12.500a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0z',
  lightOn: 'M8 9h8l-2 4v7a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-7zM12 2v3M5 3l2 2.500M19 3l-2 2.500',
  lightOff: 'M8 9h8l-2 4v7a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-7zM8 9V6h8v3',
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
