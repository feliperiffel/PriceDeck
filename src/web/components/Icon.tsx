import add from '../icons/add.webp';
import camera from '../icons/camera.webp';
import compare from '../icons/compare.webp';
import data from '../icons/data.svg';
import friends from '../icons/friends.svg';
import lightOff from '../icons/light-off.webp';
import lightOn from '../icons/light-on.webp';
import list from '../icons/list.webp';
import logo from '../icons/logo.webp';
import menu from '../icons/menu.webp';
import recent from '../icons/recent.webp';
import scan from '../icons/scan.webp';
import search from '../icons/search.webp';
import sources from '../icons/sources.svg';

const ICONS = { add, camera, compare, data, friends, lightOff, lightOn, list, logo, menu, recent, scan, search, sources };

/** Decorative: the button or title next to it says what it is. */
export function Icon({ name, size = 30 }: { name: keyof typeof ICONS; size?: number }) {
  return <img src={ICONS[name]} alt="" width={size} height={size} />;
}
