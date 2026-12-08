import type Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { ReactLenis, useLenis } from 'lenis/react';
import { useReducedMotion } from 'framer-motion';
import { useEffect } from 'react';

let current: Lenis | undefined;

/** Keeps a handle on the page's Lenis instance so plain functions (the router) can reach it. */
function Register() {
  const lenis = useLenis();
  useEffect(() => {
    current = lenis;
    return () => {
      current = undefined;
    };
  }, [lenis]);
  return null;
}

/**
 * Smooth wheel scrolling for the page. With reduced motion it isn't mounted at all, so the page keeps
 * plain native scrolling. Anything that scrolls on its own (text areas, panels, lists) keeps native scrolling too.
 */
export function SmoothScroll() {
  const reduced = useReducedMotion();
  if (reduced) return null;
  return (
    <ReactLenis root options={{ lerp: 0.12, allowNestedScroll: true }}>
      <Register />
    </ReactLenis>
  );
}

/**
 * Scrolls the page to a position or element. Instant by default (route changes), smooth when asked and motion is allowed.
 * Goes through Lenis when it's running, so a scroll that is still easing can't drag the new position away.
 */
export function scrollPage(target: number | HTMLElement, smooth = false) {
  if (current) {
    current.scrollTo(target, smooth ? { offset: 0 } : { immediate: true, force: true });
    return;
  }
  if (typeof target === 'number') window.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior });
  else target.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
}
