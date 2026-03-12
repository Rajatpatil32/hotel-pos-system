import { useState, useEffect } from 'react';

/**
 * useMediaQuery — reactive media query hook.
 * Subscribes to matchMedia and re-renders on change.
 * Safe for SSR (returns false until mounted).
 *
 * @param {string} query - CSS media query string, e.g. '(max-width: 768px)'
 * @returns {boolean}
 */
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia(query);
    const handler = (e) => setMatches(e.matches);

    // Modern API
    if (mql.addEventListener) {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    // Legacy Safari fallback
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, [query]);

  return matches;
}

export const BREAKPOINTS = {
  mobile:  '(max-width: 768px)',
  tablet:  '(max-width: 1024px)',
  small:   '(max-width: 480px)',
  tiny:    '(max-width: 360px)',
};