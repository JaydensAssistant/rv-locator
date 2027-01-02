/**
 * Closes the open dock or strip on a tap beside it, and lets every drag through.
 *
 * A layer over the page used to do this. It also took each scroll and each map
 * pan. Nothing lies over the page now: the press is only watched, and it counts
 * as a tap when the finger comes up within 10px of where it went down. That tap
 * closes, and does nothing to what is under it.
 */

export const TAP_SLOP_PX = 10;
/** A click follows its touch at once. Later than this it belongs to another one. */
const CLICK_WAIT_MS = 400;

export class OutsideTap {
	private press: { id: number; x: number; y: number } | null = null;
	/** The pointerup that closed. What is under it asks `took`. */
	private taken: Event | null = null;
	private swallowUntil = 0;
	private stop: (() => void) | null = null;

	constructor(
		private readonly doc: Document,
		/** Something is open that this press is not on. */
		private readonly applies: (target: Element | null) => boolean,
		private readonly close: () => void,
	) {}

	start(): void {
		const view = this.doc.defaultView;
		if (this.stop || !view) return;
		const on = [
			['pointerdown', this.down],
			['pointermove', this.move],
			['pointerup', this.up],
			['pointercancel', this.cancel],
			['touchend', this.touchEnd],
			['click', this.click],
		] as const;
		// On the window, ahead of everything on the page.
		for (const [type, run] of on) view.addEventListener(type, run as EventListener, { capture: true, passive: type === 'pointermove' });
		this.stop = () => {
			for (const [type, run] of on) view.removeEventListener(type, run as EventListener, { capture: true });
		};
	}

	end(): void {
		this.stop?.();
		this.stop = null;
		this.press = null;
		this.taken = null;
		this.swallowUntil = 0;
	}

	/** This pointerup was a tap that only closed. The map hears of a tap before any click. */
	took(event: Event): boolean {
		return this.taken === event;
	}

	private readonly down = (event: PointerEvent): void => {
		this.swallowUntil = 0;
		this.taken = null;
		this.press = null;
		if (!event.isPrimary || event.button > 0) return;
		const target = event.target as Element | null;
		if (this.applies(typeof target?.closest === 'function' ? target : null)) this.press = { id: event.pointerId, x: event.clientX, y: event.clientY };
	};

	private readonly move = (event: PointerEvent): void => {
		const { press } = this;
		if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP_PX) this.press = null;
	};

	/** The browser took the finger for a scroll. */
	private readonly cancel = (): void => { this.press = null; };

	private readonly up = (event: PointerEvent): void => {
		const { press } = this;
		this.press = null;
		if (press?.id !== event.pointerId || Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP_PX) return;
		this.taken = event;
		this.swallowUntil = Date.now() + CLICK_WAIT_MS;
		this.close();
	};

	/** Stops the click, and the focus a field would get, where they start. */
	private readonly touchEnd = (event: TouchEvent): void => {
		if (Date.now() < this.swallowUntil && event.cancelable) event.preventDefault();
	};

	private readonly click = (event: MouseEvent): void => {
		if (Date.now() >= this.swallowUntil) return;
		this.swallowUntil = 0;
		event.preventDefault();
		event.stopImmediatePropagation();
	};
}
