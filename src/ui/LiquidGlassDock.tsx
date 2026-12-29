'use client';

/**
 * LiquidGlassDock — the floating liquid-glass navigation dock primitives.
 *
 * Two shells render a thumb-reachable bottom bar (the workspace `MobileBar`
 * and the Explore `MobileTabBar`), and both spoke the same visual language
 * with different code: the active destination just changed colour. This
 * module is the one place the dock behaviour lives, so the two bars can
 * never drift apart again:
 *
 *   - `DockIndicator` — a single capsule that springs from the previous
 *     destination to the active one (framer-motion `layoutId`), carrying the
 *     accent glow with it. It renders as a plain static capsule when the
 *     user has asked for reduced motion (in-app setting or OS preference).
 *   - `DockIcon` — the icon tile inside an item. Becoming active pops it
 *     (scale keyframes on a spring) and lifts it a touch; the accent glow
 *     itself is tokenised in `liquid-glass.css` (`.lg-dock__icon`), so light
 *     theme, high contrast and forced colours stay consistent.
 *
 * The dock surface (`.lg-dock` in `liquid-glass.css`) deliberately uses no
 * backdrop blur: the bars sit over continuously scrolling content on phones
 * and small tablets, where the existing mobile glass rules already disable
 * blur passes. The liquid-glass read comes from layered sheen, specular
 * rim, border and shadow tokens instead.
 */

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useTheme } from '../app/theme';
import { cx } from './primitives';

/** True when either the in-app motion setting or the OS asks for quiet motion. */
export function useDockMotionSkipped(): boolean {
  const { reducedMotion } = useTheme();
  const systemReducedMotion = useReducedMotion();
  return Boolean(reducedMotion || systemReducedMotion);
}

/**
 * The sliding active capsule. Render inside the item element (which must be
 * `position: relative`); each dock passes its own `layoutId` so the capsule
 * animates between items of the same bar and never flies between bars.
 */
export function DockIndicator({ layoutId, active }: { layoutId: string; active: boolean }) {
  const skipMotion = useDockMotionSkipped();
  if (!active) return null;
  if (skipMotion) {
    return <span aria-hidden="true" className="lg-dock__indicator" />;
  }
  return (
    <motion.span
      aria-hidden="true"
      layoutId={layoutId}
      className="lg-dock__indicator"
      transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.9 }}
    />
  );
}

/**
 * The icon tile of a dock item. `active` pops and lifts it; with reduced
 * motion it is a plain span and the CSS glow alone carries the state.
 */
export function DockIcon({
  active,
  className,
  children,
}: {
  active: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const skipMotion = useDockMotionSkipped();
  if (skipMotion) {
    return <span className={cx('lg-dock__icon', className)}>{children}</span>;
  }
  return (
    <motion.span
      className={cx('lg-dock__icon', className)}
      // Springs take exactly two keyframes, so the pop is the under-damped
      // overshoot on the way to the active scale, not a keyframe sequence.
      animate={active ? { y: -2, scale: 1.12 } : { y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 500, damping: 17, mass: 0.7 }}
    >
      {children}
    </motion.span>
  );
}
