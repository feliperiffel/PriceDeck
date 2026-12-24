import { createContext, useContext, useSyncExternalStore } from 'react';

const wide = window.matchMedia('(min-width: 900px)');
/** A phone on its side is wide enough, but its shorter side gives it away. */
const PHONE_MAX_SIDE = 600;

function isDesktop(): boolean {
  return wide.matches && Math.min(window.screen.width, window.screen.height) >= PHONE_MAX_SIDE;
}

function subscribe(onChange: () => void): () => void {
  wide.addEventListener('change', onChange);
  return () => wide.removeEventListener('change', onChange);
}

/** Decided by the room PriceDeck has, so a narrow window on a computer uses the phone layout. */
export function useDesktopLayout(): boolean {
  return useSyncExternalStore(subscribe, isDesktop);
}

export const DesktopContext = createContext(false);
export const useDesktop = () => useContext(DesktopContext);
