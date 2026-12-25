/** Space kept between the field and the edges of what is visible. */
const MARGIN = 12;
/** Bars of the browser come and go too, but no keyboard is this short. */
const KEYBOARD_MIN_HEIGHT = 120;
/** iPhones finish their own scrolling after the keyboard opens. */
const SETTLE_MS = 350;

interface Range {
  top: number;
  bottom: number;
}

/** How far to scroll to show the box. What does not fit is shown from its top. */
export function scrollNeeded(box: Range, visible: Range): number {
  const above = box.top - (visible.top + MARGIN);
  const below = box.bottom - (visible.bottom - MARGIN);
  if (above < 0) return above;
  return below > 0 ? Math.min(above, below) : 0;
}

/**
 * The part of this page that the keyboard does not cover.
 * Home Assistant shows PriceDeck in a frame, and on iPhones only the outer page knows about the keyboard.
 */
function visibleRange(): Range {
  const own = window.visualViewport;
  let top = own?.offsetTop ?? 0;
  let bottom = own ? own.offsetTop + own.height : window.innerHeight;
  try {
    const frame = window.frameElement;
    const outer = window.parent.visualViewport;
    if (frame && outer) {
      const frameTop = frame.getBoundingClientRect().top;
      top = Math.max(top, outer.offsetTop - frameTop);
      bottom = Math.min(bottom, outer.offsetTop + outer.height - frameTop);
    }
  } catch {
    // The outer page belongs to another site, so it cannot be read.
  }
  return { top, bottom };
}

function focusedField(): HTMLElement | null {
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement) return field;
  return field instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button'].includes(field.type) ? field : null;
}

function scrollerOf(element: HTMLElement): Element | null {
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return document.scrollingElement;
}

/** Keeps the field being typed in above the keyboard, and hides the tabs meanwhile. */
export function followKeyboard(): void {
  const root = document.documentElement;
  const touch = window.matchMedia('(pointer: coarse)');
  let width = window.innerWidth;
  let tallest = 0;

  function update(resized: boolean) {
    const field = focusedField();
    const visible = visibleRange();
    const height = visible.bottom - visible.top;
    if (window.innerWidth !== width || (resized && !field)) tallest = 0;
    width = window.innerWidth;
    tallest = Math.max(tallest, height);
    // Losing the focus is not enough: the tabs would come back under the finger that is tapping a button.
    const open = touch.matches && tallest - height >= KEYBOARD_MIN_HEIGHT && (field !== null || root.classList.contains('typing'));
    root.classList.toggle('typing', open);
    // Room to scroll the last fields above a keyboard that covers the page instead of shrinking it.
    root.style.setProperty('--covered', `${open ? Math.max(0, Math.round(window.innerHeight - visible.bottom)) : 0}px`);
    if (!field) return;
    // The label and the options of a list belong to the field.
    const box = (field.closest('.field, label') ?? field).getBoundingClientRect();
    const distance = scrollNeeded(box, visible);
    if (distance) scrollerOf(field)?.scrollBy(0, distance);
  }

  const onResize = () => requestAnimationFrame(() => update(true));
  const onFocus = () => {
    if (!focusedField()) return;
    // The next frame already has the options that the focus opened.
    requestAnimationFrame(() => update(false));
    setTimeout(() => update(false), SETTLE_MS);
  };

  update(false);
  document.addEventListener('focusin', onFocus);
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);
  try {
    if (window.frameElement) {
      const outer = window.parent.visualViewport;
      outer?.addEventListener('resize', onResize);
      // The outer page may outlive this one.
      window.addEventListener('pagehide', () => outer?.removeEventListener('resize', onResize));
    }
  } catch {
    // Same as above: another site.
  }
}
