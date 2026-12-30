/**
 * Hides and shows Obsidian's own phone bars, the way its scroll rule does.
 *
 * On iPhone the app draws those bars, so CSS cannot reach them. `mobileNavbar`
 * is not public API. Every call checks its shape first. When it is missing or
 * renamed, `hide` answers false and the caller hides only its own capsule.
 */

interface MobileNavbar {
	hideNavigation(): void;
	restoreNavigation(animate?: boolean): void;
}

export const HIDDEN_NAV_CLASS = 'is-hidden-nav';

function asNavbar(value: unknown): MobileNavbar | null {
	const bar = value as Partial<MobileNavbar> | null | undefined;
	return typeof bar?.hideNavigation === 'function' && typeof bar.restoreNavigation === 'function' ? bar as MobileNavbar : null;
}

export class NativeBars {
	/** True while the bars are away because of us. Only then do we bring them back. */
	private ours = false;

	constructor(private readonly navbar: () => unknown, private readonly body: () => HTMLElement | null) {}

	hidden(): boolean {
		return this.body()?.classList.contains(HIDDEN_NAV_CLASS) === true;
	}

	/** True when the bars are away. False means Obsidian could not do it. */
	hide(): boolean {
		if (this.hidden()) return true;
		const bar = asNavbar(this.navbar());
		if (!bar) return false;
		try {
			bar.hideNavigation();
		} catch {
			return false;
		}
		this.ours = this.hidden();
		return this.ours;
	}

	/** The bars are away, and `restore` would bring them back. */
	holding(): boolean {
		return this.ours;
	}

	/** Undo our own hide. Bars that Obsidian hid stay as they are. */
	restore(): void {
		if (!this.ours) return;
		this.ours = false;
		try {
			asNavbar(this.navbar())?.restoreNavigation(true);
		} catch {
			/* Obsidian brings them back on the next tap. */
		}
	}

	/** The person scrolled up. Obsidian shows the bars then, whoever hid them. */
	show(): void {
		if (this.hidden()) this.ours = true;
		this.restore();
	}

	/** Obsidian brought the bars back by itself, on a tap or a new screen. */
	noteShown(): void {
		this.ours = false;
	}
}

/**
 * The capsule first, Obsidian's bars two frames later.
 *
 * Hiding the bars puts a class on the body that restyles every element. On a
 * hub with fifty cards that is 5,000 of them and 70ms on a desktop, against 9ms
 * for a note. A phone can spend the whole 200ms fade on it, and the capsule was
 * then simply gone. A fade that is already on screen runs beside that work.
 */
export class FadeFirst {
	private frame = 0;

	constructor(
		private readonly bars: Pick<NativeBars, 'hide' | 'show' | 'hidden' | 'holding'>,
		/** The capsule only. */
		private readonly capsule: (away: boolean) => void,
		/** The capsule goes back to what the page says. */
		private readonly settle: () => void,
		private readonly view: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>,
	) {}

	/** The bars are about to follow. Until then the page still says the opposite. */
	leading(): boolean {
		return this.frame !== 0;
	}

	hide(): boolean {
		if (this.bars.hidden() && !this.frame) return true;
		this.lead(true, () => { this.bars.hide(); });
		return true;
	}

	restore(): void {
		if (!this.frame && !this.bars.hidden() && !this.bars.holding()) return;
		this.lead(false, () => { this.bars.show(); });
	}

	stop(): void {
		if (this.frame) this.view.cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.going = null;
	}

	private going: boolean | null = null;

	private lead(away: boolean, follow: () => void): void {
		if (this.going === away) return;
		this.stop();
		this.going = away;
		this.capsule(away);
		this.frame = this.view.requestAnimationFrame(() => {
			this.frame = this.view.requestAnimationFrame(() => {
				this.stop();
				follow();
				this.settle();
			});
		});
	}
}

/**
 * The page around a full-size hub list never scrolls by hand. Obsidian still
 * hears it move when the hub opens over a note that was left scrolled, and hides
 * the bars. Call this before Obsidian handles that scroll: bars it takes away
 * come straight back, and bars that were already away stay away.
 */
export function keepBarsThroughPageJolt(
	target: Element | null,
	bars: Pick<NativeBars, 'hidden' | 'show'>,
	after: (check: () => void) => void,
): void {
	if (typeof target?.closest !== 'function') return;
	if (!target.closest('.rv-locator-full-base') || target.closest('.rv-locator-scroll') || bars.hidden()) return;
	after(() => { if (bars.hidden()) bars.show(); });
}

/** Obsidian ignores a step under an eighth of a line. */
const STEP_PX = 3;
/** Momentum goes on after the finger. A scroll later than this is not the person's. */
const USER_MS = 2_500;

/**
 * The hub list scrolls inside our own view, so Obsidian never hears about it.
 * Down hides, up or the very top shows. A scroll the plugin makes to restore a
 * place does neither.
 */
export class ListScrollHide {
	private readonly tops = new WeakMap<Element, number>();
	private touched: Element | null = null;
	private touchedAt = 0;

	constructor(
		private readonly on: () => boolean,
		private readonly bars: { hide(): boolean; restore(): void },
		private readonly now: () => number = () => Date.now(),
	) {}

	/** A finger moved on this list. */
	touch(list: Element): void {
		if (this.touched !== list) this.tops.set(list, listTop(list));
		this.touched = list;
		this.touchedAt = this.now();
	}

	scroll(list: Element): void {
		const top = listTop(list);
		const before = this.tops.get(list) ?? top;
		this.tops.set(list, top);
		if (this.touched !== list || this.now() - this.touchedAt > USER_MS || !this.on()) return;
		// Momentum keeps the window open for as long as it lasts.
		this.touchedAt = this.now();
		const step = top - before;
		if (top < 1 || step <= -STEP_PX) this.bars.restore();
		else if (step >= STEP_PX) this.bars.hide();
	}
}

/** The bounce past either end is not a change of direction. */
function listTop(list: Element): number {
	return Math.min(Math.max(0, list.scrollTop), Math.max(0, list.scrollHeight - list.clientHeight));
}
