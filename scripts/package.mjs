// Assembles release/pricedeck: the container build context, which can also be copied
// to Home Assistant as a local app.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const config = readFileSync('pricedeck/config.yaml', 'utf8');
if (!config.includes(`version: "${version}"`)) {
  throw new Error(`pricedeck/config.yaml must have version "${version}", the same as package.json`);
}
if (!config.includes(`ingress_entry: "?v=${version}"`)) throw new Error(`pricedeck/config.yaml must have ingress_entry "?v=${version}"`);
rmSync('release', { recursive: true, force: true });
cpSync('pricedeck', 'release/pricedeck', { recursive: true });
// Without "image", Home Assistant builds this folder instead of downloading the published version.
writeFileSync('release/pricedeck/config.yaml', config.replace(/^image:.*\r?\n/m, ''));
cpSync('dist', 'release/pricedeck/dist', { recursive: true });
console.log(`release/pricedeck ${version} is ready`);
