/**
 * The one way anything of the dock comes, goes, or changes: the capsule, the tray, the
 * strips, and what the capsule says. It springs up 10px into its place, and it sinks back
 * there. The tray does the same as transitions in styles.css, with the same numbers.
 *
 * One exception: bars that leave because a page is scrolled. iOS draws the buttons beside
 * the capsule then, and the capsule follows their fade (capsule-fade.ts).
 *
 * Only opacity and transform move, so a busy page cannot stall what has started.
 */

export const DOCK_IN = { move: 340, show: 120, spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)' } as const;
export const DOCK_OUT = { move: 180, fade: 140 } as const;
export const DOCK_AWAY = 'translateY(10px) scale(0.94)';
/** Reduce Motion: the same fade in both directions, in place. */
export const DOCK_STILL_MS = 120;

export interface DockPose { transform: string; opacity: string }

export const AWAY_POSE: DockPose = { transform: DOCK_AWAY, opacity: '0' };

export function stillMotion(doc: Document): boolean {
	return doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** Where it is on screen now, also halfway through a move. */
export function poseOf(el: HTMLElement): DockPose {
	const style = el.ownerDocument.defaultView?.getComputedStyle(el);
	return { transform: style?.transform || 'none', opacity: style?.opacity || '1' };
}

/** Into its place, from below or from wherever it is. The first one returned ends last. */
export function springIn(el: HTMLElement, from: DockPose = AWAY_POSE, id = ''): Animation[] {
	if (typeof el.animate !== 'function') return [];
	if (stillMotion(el.ownerDocument)) return [el.animate([{ opacity: from.opacity }, { opacity: 1 }], { id, duration: DOCK_STILL_MS, fill: 'backwards' })];
	return [
		el.animate([{ transform: from.transform }, { transform: 'none' }], { id, duration: DOCK_IN.move, easing: DOCK_IN.spring, fill: 'backwards' }),
		el.animate([{ opacity: from.opacity }, { opacity: 1 }], { id, duration: DOCK_IN.show, easing: 'ease-out', fill: 'backwards' }),
	];
}

/** Out of its place, from wherever it is. It stays gone until the animation is cancelled. */
export function sinkOut(el: HTMLElement, from: DockPose = poseOf(el), id = ''): Animation[] {
	if (typeof el.animate !== 'function') return [];
	// What hides it for good may already be on it. Until the end it is still seen.
	const seen = { visibility: 'visible' };
	if (stillMotion(el.ownerDocument)) return [el.animate([{ opacity: from.opacity, ...seen }, { opacity: 0, ...seen }], { id, duration: DOCK_STILL_MS, fill: 'forwards' })];
	return [
		el.animate([{ transform: from.transform, ...seen }, { transform: DOCK_AWAY, ...seen }], { id, duration: DOCK_OUT.move, easing: 'ease-in', fill: 'forwards' }),
		el.animate([{ opacity: from.opacity }, { opacity: 0 }], { id, duration: DOCK_OUT.fade, easing: 'ease-in', fill: 'forwards' }),
	];
}
