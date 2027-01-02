import { Modal, Notice, type App } from 'obsidian';
import { CAPSULE_HIDE, CAPSULE_SHOW } from './capsule-fade';

/**
 * When each step of a fade on the hub happened, to compare with a screen recording.
 * The numbers stay in memory until Obsidian closes. Nothing is saved, sent, or shown
 * unless someone opens obsidian://rv-fade-timings.
 */

const KEPT = 200;
/** The first step of a scroll starts the fade, so its speed is known only a few steps later. After this it is another scroll. */
const SPEED_WAIT_MS = 400;

/** All on the clock of `performance.now()`. */
interface FadeTimes {
	/** The scroll that started it. */
	trigger: number;
	/** The capsule's fade is on screen. */
	ready: number | null;
	/** The native call starts and returns. */
	call: number | null;
	back: number | null;
	/** The frame after the call. A long gap from `back` is the page restyling. */
	painted: number | null;
	/** The capsule leaves its hold. */
	fade: number | null;
}

interface FadeEntry extends FadeTimes {
	away: boolean;
	clock: Date;
	/** Px a second, down is positive, and when it was known. */
	speed: number | null;
	speedAt: number | null;
}

/** What one lead reports, step by step. A lead that turned around never reports its call. */
export interface FadeRun {
	ready(now: number): void;
	call(now: number): void;
	back(now: number, fade: number | null): void;
	painted(now: number, fade: number | null): void;
}

export class FadeLog {
	private entries: FadeEntry[] = [];

	start(away: boolean, trigger: number): FadeRun {
		const entry: FadeEntry = { away, trigger, clock: new Date(), speed: null, speedAt: null, ready: null, call: null, back: null, painted: null, fade: null };
		this.entries = [...this.entries.slice(1 - KEPT), entry];
		return {
			ready: (now) => { entry.ready = now; },
			call: (now) => { entry.call = now; },
			back: (now, fade) => {
				entry.back = now;
				entry.fade = fade;
			},
			painted: (now, fade) => {
				entry.painted = now;
				entry.fade = fade ?? entry.fade;
			},
		};
	}

	/** The list scrolled. The first speed after a fade was triggered goes with that fade. */
	scrolled(now: number, speed: () => number | null): void {
		const entry = this.entries[this.entries.length - 1];
		if (!entry || entry.speed !== null || now - entry.trigger > SPEED_WAIT_MS) return;
		entry.speed = speed();
		if (entry.speed !== null) entry.speedAt = now;
	}

	clear(): void {
		this.entries = [];
	}

	text(): string {
		const pair = (key: 'hold' | 'left' | 'beside' | 'fade'): string => `${CAPSULE_HIDE[key]}/${CAPSULE_SHOW[key]}`;
		return [
			`Hide/show in ms: hold ${pair('hold')}, left after the call ${pair('left')}, note hold ${pair('beside')}, fade ${pair('fade')}`,
			'Ms from the trigger. Speed in px/s, down is positive, and when it was known (at). Native call and its return (back), next frame, capsule leaves its hold (fade). - means none.',
			'clock,way,speed,at,ready,call,back,next,fade',
			...this.entries.map(line),
		].join('\n');
	}
}

function line(entry: FadeEntry): string {
	const { clock } = entry;
	const two = (value: number): string => String(value).padStart(2, '0');
	const time = `${two(clock.getHours())}:${two(clock.getMinutes())}:${two(clock.getSeconds())}.${String(clock.getMilliseconds()).padStart(3, '0')}`;
	const since = (at: number | null): string => at === null ? '-' : String(Math.round(at - entry.trigger));
	return [time, entry.away ? 'hide' : 'show', entry.speed ?? '-', since(entry.speedAt),
		since(entry.ready), since(entry.call), since(entry.back), since(entry.painted), since(entry.fade)].join(',');
}

export class FadeTimingsModal extends Modal {
	constructor(app: App, private readonly log: FadeLog) {
		super(app);
	}

	onOpen(): void {
		const text = this.log.text();
		this.titleEl.setText('Fade timings');
		this.contentEl.createEl('pre', { cls: 'rv-fade-timings', text });
		const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' });
		buttons.createEl('button', { text: 'Copy', cls: 'mod-cta' }).addEventListener('click', () => {
			void navigator.clipboard.writeText(text).then(() => { new Notice('Copied.'); }, () => { new Notice('Could not copy. Select the text instead.'); });
		});
		buttons.createEl('button', { text: 'Clear' }).addEventListener('click', () => {
			this.log.clear();
			this.close();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
