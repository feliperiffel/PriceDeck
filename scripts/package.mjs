// Assembles release/pricedeck: the folder that is copied to Home Assistant.
import { cpSync, readFileSync, rmSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const config = readFileSync('pricedeck/config.yaml', 'utf8');
if (!config.includes(`version: "${version}"`)) {
  throw new Error(`pricedeck/config.yaml must have version "${version}", the same as package.json`);
}
rmSync('release', { recursive: true, force: true });
cpSync('pricedeck', 'release/pricedeck', { recursive: true });
cpSync('dist', 'release/pricedeck/dist', { recursive: true });
console.log(`release/pricedeck ${version} is ready`);
