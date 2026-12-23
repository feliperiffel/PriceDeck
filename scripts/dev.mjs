process.env.PRICEDECK_DEV = '1';
process.env.PRICEDECK_DATA ??= 'data';
await import('../dist/server.mjs');
