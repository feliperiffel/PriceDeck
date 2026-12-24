import add from '../icons/add.webp';
import camera from '../icons/camera.webp';
import lightOff from '../icons/light-off.webp';
import lightOn from '../icons/light-on.webp';
import list from '../icons/list.webp';
import logo from '../icons/logo.webp';
import menu from '../icons/menu.webp';
import recent from '../icons/recent.webp';
import scan from '../icons/scan.webp';
import search from '../icons/search.webp';

const ICONS = { add, camera, lightOff, lightOn, list, logo, menu, recent, scan, search };

/** Decorative: the button or title next to it says what it is. */
export function Icon({ name, size = 30 }: { name: keyof typeof ICONS; size?: number }) {
  return <img src={ICONS[name]} alt="" width={size} height={size} />;
}
