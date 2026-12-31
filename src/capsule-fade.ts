/**
 * The one fade of the navigation capsule, on every screen and for every reason.
 *
 * The iPhone app draws the buttons beside it natively, so the numbers are fitted
 * to screen recordings of those, not to Obsidian's stylesheet. Only opacity and
 * scale move. The browser can run both apart from the page, so a page that is
 * busy restyling itself cannot stall a fade that has started.
 */

interface Leg { hold: number; left: number; beside: number; fade: number; easing: string; turn: string }

/**
 * Who else is moving.
 * - `ahead`: the native buttons are told after this fade has started. See FadeFirst in native-bars.ts.
 * - `beside`: Obsidian has just told them itself, as when a note is scrolled.
 * - `alone`: the buttons stay as they are.
 */
export type FadeCue = 'ahead' | 'beside' | 'alone';

/**
 * `hold` is for `ahead`, and `beside` for `beside`: how long the native buttons take to
 * start, seen from here. Both are fixed, whatever the scroll speed.
 *
 * `hold` is fitted to the recording of the hub of 2026-12-31 that has no frozen frames.
 * An earlier 205 was fitted to one where the screen stood still, and came out 100ms late.
 *
 * `left` is how much of the hold remains when the native call returns. The call comes two
 * frames into the hold, 33ms, so `left` is `hold` less those: on time, nothing moves. To
 * refine it from a recording: new `left` = `left` + native halfway time - capsule halfway time.
 *
 * `beside` is provisional: the 30ms after which Obsidian 1.16 tells the iPhone app that its
 * class changed. No recording of a note backs it yet.
 */
export const CAPSULE_HIDE: Leg = { hold: 105, left: 72, beside: 30, fade: 120, easing: 'linear', turn: 'ease-in' };
export const CAPSULE_SHOW: Leg = { hold: 75, left: 42, beside: 30, fade: 240, easing: 'ease-in-out', turn: 'ease-in-out' };
/** The size it has grown to when it is gone. The same number is in styles.css. */
export const CAPSULE_AWAY_SCALE = 1.1;

export interface FadePlan {
	keyframes: Keyframe[];
	duration: number;
	/** How long it stands still first. 0 for a turn. */
	hold: number;
}

/**
 * From where the capsule is now to where it has to be. From rest it holds first,
 * so that it moves when the native buttons do. The hold is a pair of equal
 * keyframes, because a browser may keep an animation with a `delay` on the busy
 * page until the delay is over.
 *
 * Turned around halfway it never stands still. It takes the same share of the
 * hold and the fade as it has distance left, in one curve that starts slowly.
 */
export function capsuleFade(away: boolean, from: { opacity: number; scale: number }, cue: FadeCue, turning = false): FadePlan | null {
	const leg = away ? CAPSULE_HIDE : CAPSULE_SHOW;
	const end = away ? { opacity: 0, scale: CAPSULE_AWAY_SCALE } : { opacity: 1, scale: 1 };
	const left = Math.min(1, Math.abs(end.opacity - from.opacity));
	if (left < 0.01) return null;
	const wait = cue === 'ahead' ? leg.hold : cue === 'beside' ? leg.beside : 0;
	const hold = turning ? 0 : wait;
	const fade = Math.max(1, Math.round((leg.fade + wait - hold) * left));
	const duration = hold + fade;
	const start = { opacity: from.opacity, scale: String(from.scale) };
	return {
		duration,
		hold,
		keyframes: [
			...(hold ? [{ ...start, offset: 0 }] : []),
			{ ...start, offset: hold / duration, easing: turning && wait ? leg.turn : leg.easing },
			{ opacity: end.opacity, scale: String(end.scale), offset: 1 },
		],
	};
}

const FADING_CLASS = 'is-fading';
/** One frame at 60 a second. */
const FRAME_MS = 17;
/** A smaller correction is not worth starting the animation again. */
const CLOSE_MS = 2;

export class CapsuleFade {
	private running: Animation | null = null;
	/** The running fade, when it has a hold that follows the native call. */
	private held: { animation: Animation; hold: number; left: number } | null = null;
	private frame = 0;

	constructor(
		private readonly root: HTMLElement,
		private readonly capsule: HTMLElement,
	) {}

	/**
	 * Call right after `is-away` changed on the root. The class holds the end
	 * state, so with no animation, or Reduce Motion, the change is instant.
	 * Resolves once the fade is on screen.
	 */
	run(away: boolean, from: { opacity: number; scale: number }, cue: FadeCue): Promise<void> {
		const turning = this.running !== null;
		this.stop();
		const view = this.capsule.ownerDocument.defaultView;
		const still = view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
		const plan = still || typeof this.capsule.animate !== 'function' ? null : capsuleFade(away, from, cue, turning);
		if (!plan) return Promise.resolve();
		// The start time is settled a frame after `animate`, and can lie just ahead of that frame.
		// Without a fill the class's end state would show through for it: a flash.
		const animation = this.capsule.animate(plan.keyframes, { duration: plan.duration, fill: 'both' });
		this.running = animation;
		if (cue === 'ahead' && plan.hold) this.held = { animation, hold: plan.hold, left: (away ? CAPSULE_HIDE : CAPSULE_SHOW).left };
		this.root.classList.add(FADING_CLASS);
		const over = (): void => {
			if (this.running === animation) this.stop();
		};
		animation.finished.then(over, over);
		return animation.ready.then(() => {}, () => {});
	}

	/** When the hold ends, on the clock of `performance.now()`. Null for a fade that does not follow the native call. */
	begins(): number | null {
		const start = this.held?.animation.startTime;
		return this.held && start != null ? Number(start) + this.held.hold : null;
	}

	/**
	 * The native call comes on the next frame. When that is later than planned, the hold
	 * grows now. The call restyles the whole page, and until that is done the screen keeps
	 * running the fade it already has, so a hold that grows afterward would come too late.
	 */
	callIsNext(now: number): void {
		if (this.held) this.holdUntil(now + FRAME_MS + this.held.left, now, true);
	}

	/** The native call returned. From there exactly `left` of the hold remains. */
	called(at: number): void {
		const { held } = this;
		if (!held) return;
		const until = at + held.left;
		const begins = this.begins();
		if (begins === null || until <= begins) {
			this.holdUntil(until, at);
			return;
		}
		// Longer: only once the page is restyled, and only if the fade has not begun by then.
		const view = this.capsule.ownerDocument.defaultView;
		if (!view) return;
		view.cancelAnimationFrame(this.frame);
		this.frame = view.requestAnimationFrame(() => {
			this.frame = 0;
			if (this.held === held) this.holdUntil(until, performance.now(), true);
		});
	}

	/** Ends the hold at `until`. A fade that has begun is left alone, so it never goes back. */
	private holdUntil(until: number, now: number, onlyLonger = false): void {
		if (!this.held) return;
		const { animation, hold } = this.held;
		const begins = this.begins();
		if (begins !== null) {
			const longer = until - begins;
			if (now >= begins || Math.abs(longer) < CLOSE_MS || (onlyLonger && longer < 0)) return;
			// It takes a frame to reach the screen, and the fade could begin in that time.
			if (longer > 0 && now + FRAME_MS >= begins) return;
		}
		// The page's clock stands still within a frame, so the time since then is not in it yet.
		const clock = Number(this.capsule.ownerDocument.timeline?.currentTime ?? now);
		// `currentTime`, not `startTime`: WebKit hands only the first on to a fade that already runs on screen.
		animation.currentTime = Math.max(0, hold - (until - clock));
	}

	/** What is on screen now, also halfway through a fade. */
	now(): { opacity: number; scale: number } {
		const style = this.capsule.ownerDocument.defaultView?.getComputedStyle(this.capsule);
		const opacity = Number.parseFloat(style?.opacity ?? '');
		const scale = Number.parseFloat(style?.scale ?? '');
		return { opacity: Number.isFinite(opacity) ? opacity : 1, scale: Number.isFinite(scale) ? scale : 1 };
	}

	stop(): void {
		const before = this.running;
		this.running = null;
		this.held = null;
		if (this.frame) this.capsule.ownerDocument.defaultView?.cancelAnimationFrame(this.frame);
		this.frame = 0;
		before?.cancel();
		this.root.classList.remove(FADING_CLASS);
	}
}
