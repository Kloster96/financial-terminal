import { useSyncExternalStore } from 'react';

/**
 * Renders one layout or the other instead of hiding a copy with CSS: no duplicated DOM, no
 * hidden content for assistive tech to trip over.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => list.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}

/** PC and tablet in landscape: the spec's table layouts (§2, §7, §9). */
export const WIDE_LAYOUT = '(min-width: 768px)';
