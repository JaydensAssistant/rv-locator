import { setIcon, type IconName } from 'obsidian';
import { FILTER_ICON, MAP_ICON, SORT_ICON } from './app-bar';
import { CAPSULE_HIDE, CapsuleFade, type FadeCue } from './capsule-fade';
import { NATIVE_ROW_TOP_PX } from './chrome-inset';
import { paintArrow } from './dock-strip';
import { MAX_ICONS } from './nav-history';
import { OutsideTap } from './outside-tap';
import { writeShift } from './phone-chrome';

/**
 * iPhone navigation: a capsule beside Obsidian's own + that opens a tray.
 *
 * It lives on the body, outside every view, and only while an RV screen shows.
 * The iPhone app draws the native row itself. The page still lays out its own
 * hidden row somewhere else, so nothing in the page says where the + is. The
 * capsule uses the position that was checked on a phone. The tab's history says
 * how many buttons the native pill holds (nav-history.ts).
 */

export type NavSurface = 'hub' | 'visit' | 'map';
export type NavTabId = 'hub' | 'filter' | 'sort' | 'campaign' | 'map';

/** What a dock button says instead of its name, and what it reads out. */
export interface DockEcho {
	label: string;
	arrow?: 'arrow-up' | 'arrow-down';
	spoken?: string;
}

export interface NavState {
	surface: NavSurface;
	/** The RV note this screen came from. Empty on the hub. */
	path: string;
	/** Switched on under this screen: an open map, filter, sort. */
	on?: readonly NavTabId[];
	/** The surface's urgency color. */
	accent: string;
	/** Filter, Sort, and Campaign say what is in force. Without one a button says its name. */
	echo?: Partial<Record<NavTabId, DockEcho>>;
}

export interface NavTabHost {
	/** Leave a full screen map. The map itself stays open. */
	leaveFullMap(): void;
	/** The path is the note this came from. Empty means a hub or a base is already on screen. */
	openHub(path: string): void;
	/** Show the filters or the sorts in the dock's place. The page under them stays. */
	openStrip(control: 'filter' | 'sort'): void;
	toggleMap(path: string): void;
	openCampaign(): void;
}

interface NavTab { id: NavTabId; label: string; icon: IconName }

/** Five, and no sixth. Hub and Map can both be lit, so they are at the two ends. */
export const NAV_TABS: readonly NavTab[] = [
	{ id: 'hub', label: 'Hub', icon: 'house' },
	{ id: 'filter', label: 'Filter', icon: FILTER_ICON },
	{ id: 'sort', label: 'Sort', icon: SORT_ICON },
	{ id: 'campaign', label: 'Campaign', icon: 'flag' },
	{ id: 'map', label: 'Map', icon: MAP_ICON },
];

const FACE: Record<NavSurface, { label: string; icon: IconName }> = {
	hub: { label: 'Hub', icon: 'house' },
	visit: { label: 'Visit', icon: 'user' },
	map: { label: 'Map', icon: MAP_ICON },
};

/** Where you are, plus the map while one is open. A visit is not one of the slots. */
export function navHighlight(surface: NavSurface, on: readonly NavTabId[] = []): NavTabId[] {
	return NAV_TABS.map((tab) => tab.id).filter((id) => id === surface || on.includes(id));
}

export function dispatchNavTab(id: NavTabId, state: Pick<NavState, 'surface' | 'path'>, host: NavTabHost): void {
	const { surface, path } = state;
	if (id === 'campaign') {
		host.openCampaign();
		return;
	}
	// The rest act on the screen under a full screen map.
	if (surface === 'map') host.leaveFullMap();
	if (id === 'map') host.toggleMap(path);
	else if (id === 'hub') host.openHub(path);
	else host.openStrip(id);
}

export interface NavGeometry {
	selector: { right: number; bottom: number; width: number; height: number };
	tray: { side: number; bottom: number };
	/** Height that content has to clear, from the bottom of the screen. */
	band: number;
}

const GAP = 12;
const CONTROL = 48;
/** Reached only on a wide screen, such as a phone on its side. */
const MAX_WIDTH = 204;
const SIDE = 28;
const NARROW_SIDE = 16;
const NARROW_BELOW = 360;
const TRAY_MAX = 420;
/** The native pill's right edge is this, plus 52px for each button it holds. Checked on a phone. */
const PILL_BASE = 34;
const PILL_ICON = 52;
/** The margin, the +, and a gap: 88px. The same from the right and from the bottom. */
const CLEAR = NATIVE_ROW_TOP_PX + GAP;
/** What the native row and its gap take from the bottom of the screen. */
export const NAV_BAND_PX = CLEAR;
/** Where 48px and two full gaps do not fit, the left gap closes to this before the capsule shrinks. */
const TIGHT_GAP = 6;
/** Under this the row has no room for a button, so the capsule goes above the row. */
const MIN_WIDTH = 36;
/** Below these widths the chevron goes, then the label. The icon always stays. */
const CHEVRON_FROM = 96;
const LABEL_FROM = 78;
const PAD = 16;
const NARROW_PAD = 10;
const ICON = 22;
/** About the icon, a gap, and the widest name. Then the same with a gap and the chevron. */
const LABEL_NEED = 59;
const CHEVRON_NEED = 75;

/** What fits in the capsule, and its side padding. An icon alone sits in the middle. */
export function navContent(width: number): { label: boolean; chevron: boolean; pad: number } {
	const label = width >= LABEL_FROM;
	const chevron = width >= CHEVRON_FROM;
	if (!label) return { label, chevron, pad: (width - ICON) / 2 };
	const spare = (width - (chevron ? CHEVRON_NEED : LABEL_NEED)) / 2;
	return { label, chevron, pad: Math.min(PAD, Math.max(NARROW_PAD, spare)) };
}

/**
 * The capsule fills the room between the native pill and the +. Its right edge
 * stays put. A button that joins the pill moves only the left edge.
 */
export function navGeometry(width: number, icons: number = MAX_ICONS): NavGeometry {
	const room = width - CLEAR - PILL_BASE - PILL_ICON * icons;
	const fit = Math.min(MAX_WIDTH, Math.max(room - GAP, Math.min(CONTROL, room - TIGHT_GAP)));
	const lifted = fit < MIN_WIDTH;
	return {
		selector: {
			right: CLEAR,
			bottom: lifted ? CLEAR : SIDE,
			width: lifted ? CONTROL : fit,
			height: CONTROL,
		},
		tray: {
			side: Math.max(width < NARROW_BELOW ? NARROW_SIDE : SIDE, Math.round((width - TRAY_MAX) / 2)),
			bottom: lifted ? CLEAR + CONTROL + GAP : CLEAR,
		},
		band: CLEAR,
	};
}

/** `tallest` is the full window height at this width. iOS shrinks either viewport for the keyboard. */
export function keyboardInset(
	tallest: number,
	inner: number,
	visual: { height: number; offsetTop: number; scale: number } | null,
): { open: boolean; inset: number } {
	const seen = visual ? Math.min(inner, visual.height * visual.scale) : inner;
	if (tallest - seen <= 120) return { open: false, inset: 0 };
	return { open: true, inset: visual ? Math.max(0, Math.round(inner - visual.offsetTop - visual.height)) : 0 };
}

/**
 * The iPhone app lays its keyboard over the page. Neither viewport changes. The app
 * writes the height here, and Obsidian places its own editing toolbar by it.
 */
export function nativeKeyboardPx(doc: Document): number {
	const view = doc.defaultView;
	if (!view) return 0;
	const height = Number.parseFloat(view.getComputedStyle(doc.documentElement).getPropertyValue('--keyboard-height'));
	return height > 0 ? Math.round(height) : 0;
}

/** Sent on the window by the app, after it has written the height. */
const KEYBOARD_EVENTS = ['keyboardWillShow', 'keyboardDidShow', 'keyboardWillHide', 'keyboardDidHide'] as const;

const PRESSABLE = '.rv-nav-selector, .rv-nav-files, .rv-nav-slot, .rv-bar-sort .rv-app-slot, .rv-map-bar button';
/** A quick tap still shows the whole growth, which takes 160ms in styles.css. */
const PRESS_MS = 170;
/** Long enough for the capsule to be gone. */
const AWAY_MS = CAPSULE_HIDE.fade + 40;
/** The same for a fade that was already going. It may still be holding, and longer than planned when the native call is late. */
const HELD_AWAY_MS = AWAY_MS + 2 * CAPSULE_HIDE.hold;

/** iOS drops `:active` on a quick tap, so a class carries the press. */
export function watchGlassPress(doc: Document): () => void {
	const view = doc.defaultView;
	if (!view) return () => {};
	let pressed: Element | null = null;
	let since = 0;
	let timer = 0;
	const clear = (): void => {
		view.clearTimeout(timer);
		pressed?.classList.remove('is-pressed');
		pressed = null;
	};
	const down = (event: Event): void => {
		clear();
		const target = event.target as Element | null;
		pressed = typeof target?.closest === 'function' ? target.closest(PRESSABLE) : null;
		since = Date.now();
		pressed?.classList.add('is-pressed');
	};
	const up = (): void => {
		view.clearTimeout(timer);
		timer = view.setTimeout(clear, Math.max(0, PRESS_MS - (Date.now() - since)));
	};
	doc.addEventListener('pointerdown', down, true);
	doc.addEventListener('pointerup', up, true);
	doc.addEventListener('pointercancel', up, true);
	return () => {
		clear();
		doc.removeEventListener('pointerdown', down, true);
		doc.removeEventListener('pointerup', up, true);
		doc.removeEventListener('pointercancel', up, true);
	};
}

const OPEN_CLASS = 'rv-nav-open';
/** The tray gives its place to a strip, or a strip to the tray: it fades where it is. */
const HANDOFF_CLASS = 'is-handoff';
/** Timed in styles.css too. */
const HANDOFF_MS = 100;
const TRAY_ID = 'rv-nav-tray';
/** A tap on any of these is not a tap beside the dock. */
const OURS = '.rv-nav-tray, .rv-nav-selector, .rv-nav-files, .rv-bar-shell';
const BODY_VARS = ['--rv-nav-band', '--rv-nav-side', '--rv-nav-strip', '--rv-nav-strip-right'] as const;
/**
 * The round X that the app floats over the keyboard to close it: 44 across, 8 from
 * the edge of the screen and 8 above the keyboard. The strip stops 12 short of it.
 */
const KEYBOARD_X_ROOM = 8 + 44 + 12;
const EDITABLE = 'input, textarea, [contenteditable="true"]';
/** iOS reports old sizes for a moment after a rotation. */
const SETTLE_MS = 400;
/** Timed in styles.css. Only a native pill that gained or lost a button sets one. */
const MOTION = ['is-shrinking', 'is-growing'] as const;

interface Parts {
	root: HTMLElement;
	tray: HTMLElement;
	selector: HTMLElement;
	files: HTMLElement;
	fade: CapsuleFade;
	icon: HTMLElement;
	label: HTMLElement;
}

/** The mirror of the button Obsidian draws top right. Measured on a phone: 22 by 19, with a short bar inside. */
function drawFilesIcon(button: HTMLElement): void {
	const ns = 'http://www.w3.org/2000/svg';
	const svg = button.ownerDocument.createElementNS(ns, 'svg');
	svg.setAttribute('class', 'svg-icon');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('aria-hidden', 'true');
	const parts: Array<[string, Record<string, string>]> = [
		['rect', { x: '2.1', y: '3.3', width: '19.8', height: '17.4', rx: '4' }],
		['path', { d: 'M6.2 7.4v9.2' }],
	];
	for (const [tag, look] of parts) {
		const part = button.ownerDocument.createElementNS(ns, tag);
		for (const [name, value] of Object.entries(look)) part.setAttribute(name, value);
		svg.appendChild(part);
	}
	button.appendChild(svg);
}

const STRIP_OUT_MS = 180;
/** The same numbers as the tray's, in styles.css. */
const STRIP_IN = { move: 340, show: 120, spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)', from: 'translateY(10px) scale(0.94)' };
const STRIP_ANIMATION = 'rv-strip-in';

function stillMotion(doc: Document): boolean {
	return doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** Where a strip is on screen now, also halfway through an animation. */
function stripNow(el: HTMLElement): { transform: string; opacity: string } {
	const style = el.ownerDocument.defaultView?.getComputedStyle(el);
	return { transform: style?.transform || 'none', opacity: style?.opacity || '1' };
}

/**
 * Search, sort, and filter arrive as the tray does. It is the glass itself that
 * moves, so the blur behind it stays. It takes taps from the first frame. One
 * that is still leaving turns around where it is. In the place of the tray it
 * only fades: the two are the same size, and a move would show both edges.
 */
export function springStripIn(bar: HTMLElement): void {
	const { ownerDocument: doc } = bar;
	const leaving = doc.querySelector<HTMLElement>(`.${PICTURE_CLASS}`);
	const inPlace = doc.querySelector(`.rv-nav.${HANDOFF_CLASS}`) !== null;
	const from = leaving ? stripNow(leaving) : { transform: inPlace ? 'none' : STRIP_IN.from, opacity: '0' };
	dropStripPicture(doc);
	if (typeof bar.animate !== 'function') return;
	for (const old of bar.getAnimations?.() ?? []) if (old.id === STRIP_ANIMATION) old.cancel();
	bar.animate([{ opacity: from.opacity }, { opacity: 1 }], { id: STRIP_ANIMATION, duration: STRIP_IN.show, easing: 'ease-out' });
	if (from.transform === 'none' || stillMotion(doc)) return;
	bar.animate([{ transform: from.transform }, { transform: 'none' }], { id: STRIP_ANIMATION, duration: STRIP_IN.move, easing: STRIP_IN.spring });
}

/**
 * Search, sort, and filter leave as the tray does, from wherever they are. The
 * strip itself is emptied and hidden at once, so what comes next never waits for
 * it. A picture of it fades. With `inPlace` the tray is coming back in the same
 * place, and the picture fades there.
 */
export function fadeStripOut(bar: HTMLElement, inPlace = false): void {
	const { ownerDocument: doc } = bar;
	const now = stripNow(bar);
	dropStripPicture(doc);
	for (const old of bar.getAnimations?.() ?? []) if (old.id === STRIP_ANIMATION) old.cancel();
	if (typeof bar.animate !== 'function') return;
	if (bar.getBoundingClientRect().height < 1) return;
	const picture = bar.cloneNode(true) as HTMLElement;
	picture.classList.add(PICTURE_CLASS);
	picture.removeAttribute('id');
	picture.setAttribute('aria-hidden', 'true');
	picture.inert = true;
	bar.after(picture);
	const rows = picture.querySelectorAll('.rv-bar-sort, .rv-strip-scroll');
	bar.querySelectorAll('.rv-bar-sort, .rv-strip-scroll').forEach((row, at) => { if (rows[at]) rows[at].scrollLeft = row.scrollLeft; });
	const fields = picture.querySelectorAll('input');
	bar.querySelectorAll('input').forEach((field, at) => { if (fields[at]) fields[at].value = field.value; });
	const still = inPlace || stillMotion(doc);
	const out = still
		? picture.animate([{ ...now }, { transform: now.transform, opacity: 0 }], { duration: inPlace ? HANDOFF_MS : STRIP_OUT_MS, easing: 'ease-in', fill: 'forwards' })
		: picture.animate([
			{ ...now, easing: 'ease-in' },
			{ opacity: 0, offset: 140 / STRIP_OUT_MS },
			{ transform: STRIP_IN.from, opacity: 0 },
		], { duration: STRIP_OUT_MS, fill: 'forwards' });
	const gone = (): void => { picture.remove(); };
	out.finished.then(gone, gone);
}

const PICTURE_CLASS = 'rv-bar-leaving';

/** Another strip is in its place now. */
export function dropStripPicture(doc: Document): void {
	doc.querySelectorAll(`.${PICTURE_CLASS}`).forEach((picture) => { picture.remove(); });
}

export class NavSelector {
	private parts: Parts | null = null;
	private state: NavState | null = null;
	private open = false;
	private away = false;
	private shift = 0;
	/** Timer of a fade out that ends in removal. 0 when none. */
	private leaving = 0;
	private stop: (() => void) | null = null;
	private frame = 0;
	private timer = 0;
	private tallest = { width: 0, height: 0 };
	/** The last layout on screen. Null before the first one, and while the keyboard hides the capsule. */
	private placed: { screen: number; width: number; bottom: number } | null = null;
	/** False while a new capsule may still get its first correction, which is part of appearing. */
	private settled = false;

	constructor(
		private readonly pick: (id: NavTabId, state: NavState) => void,
		private readonly doc: Document,
		/** How many buttons the native pill holds now. */
		private readonly icons: () => number = () => MAX_ICONS,
		/** The open tray closed. The tab that closed it, or null for any other way. */
		private readonly closed: (picked: NavTabId | null) => void = () => {},
		/** Close the open search or sort panel. False when none was open. */
		private readonly closePanel: () => boolean = () => false,
		/** Open Obsidian's file navigation. */
		private readonly openFiles: () => void = () => {},
		/** A panel is open that a tap beside it, or the capsule leaving, should close. A search with words in it is not. */
		private readonly panelYields: () => boolean = () => false,
	) {
		this.outside = new OutsideTap(
			doc,
			(target) => (this.open || this.panelYields()) && !target?.closest(OURS),
			() => {
				if (this.open) this.close();
				else this.closePanel();
			},
		);
		// From the start, so a map that opens later hears of a tap after this does.
		this.outside.start();
	}

	private readonly outside: OutsideTap;

	/** For good, when the plugin stops. */
	dispose(): void {
		this.destroy();
		this.outside.end();
	}

	/** This pointerup only closed the dock. Whatever is under it stays as it is. */
	tookTap(event: Event): boolean {
		return this.outside.took(event);
	}

	/** Match the screen. Null takes everything away. Safe to call on every repaint. */
	show(state: NavState | null): void {
		if (!state) {
			this.destroy();
			return;
		}
		this.stay();
		const parts = this.parts?.root.isConnected ? this.parts : this.mount();
		const before = this.state;
		this.state = state;
		if (before?.surface !== state.surface || before?.path !== state.path) this.close();
		if (before?.surface !== state.surface) {
			const face = FACE[state.surface];
			parts.icon.replaceChildren();
			setIcon(parts.icon, face.icon);
			parts.label.textContent = face.label;
			parts.selector.setAttribute('aria-label', `${face.label}, navigation`);
		}
		// A full screen map has the whole screen. Everywhere else Obsidian's own button is missing.
		parts.root.classList.toggle('has-files', state.surface !== 'map');
		this.paintTray(parts, state);
		this.schedule();
	}

	/** The page it belongs to is gone. It fades out first, and coming back before that ends keeps it. */
	leave(): void {
		const root = this.parts?.root;
		const view = this.doc.defaultView;
		if (!root || !view) {
			this.destroy();
			return;
		}
		if (this.leaving) return;
		this.close();
		void this.paintAway(true);
		this.leaving = view.setTimeout(() => { this.destroy(); }, this.away ? HELD_AWAY_MS : AWAY_MS);
	}

	private stay(): void {
		if (!this.leaving) return;
		this.doc.defaultView?.clearTimeout(this.leaving);
		this.leaving = 0;
		void this.paintAway(this.away);
	}

	/** The class and the fade to it, from wherever the capsule is now. */
	private paintAway(away: boolean, cue: FadeCue = 'alone'): Promise<void> {
		const parts = this.parts;
		if (!parts || parts.root.classList.contains('is-away') === away) return Promise.resolve();
		const from = parts.fade.now();
		parts.root.classList.toggle('is-away', away);
		return parts.fade.run(away, from, cue);
	}

	/**
	 * Something else has the screen. The tray closes, and the capsule fades out as
	 * Obsidian's buttons do. With the cue `ahead` those are told only after this resolves.
	 */
	setAway(away: boolean, cue: FadeCue = 'alone'): Promise<void> {
		if (this.away === away) return Promise.resolve();
		this.away = away;
		if (away) {
			this.close();
			if (this.panelYields()) this.closePanel();
		}
		return this.paintAway(away || this.leaving !== 0, cue);
	}

	/** The fade of the capsule on screen, for whoever tells the native buttons. */
	fade(): CapsuleFade | null {
		return this.parts?.fade ?? null;
	}

	/** A drawer is moving the page. The tray closes, and the capsule stays where it is on that page. */
	dismiss(): void {
		this.close();
	}

	/** Follow the page sideways, in px. */
	setShift(x: number): void {
		this.shift = x;
		writeShift(this.parts?.root, x);
	}

	/** The native pill may have changed. Look now, on the next frame, and once Obsidian has settled. */
	refresh(): void {
		this.layout();
		this.schedule();
	}

	/** The capsule's width, or null while none is on screen. Read by the tests. */
	shownWidth(): number | null {
		return this.placed?.width ?? null;
	}

	/** Back in the place of a strip, so it fades in where it will stay. */
	showTray(): void {
		const root = this.parts?.root;
		if (root && !this.open) {
			root.classList.add(HANDOFF_CLASS);
			// The closed tray waits lower and smaller. It moves up now, while nothing of it shows.
			void root.offsetHeight;
		}
		this.openTray();
		if (!this.open) root?.classList.remove(HANDOFF_CLASS);
	}

	private handOff(root: HTMLElement): void {
		root.classList.add(HANDOFF_CLASS);
		// Gone by then. Without the class it goes back, unseen, to where the next opening starts.
		this.doc.defaultView?.setTimeout(() => { root.classList.remove(HANDOFF_CLASS); }, HANDOFF_MS + 40);
	}

	isOpen(): boolean {
		return this.open;
	}

	destroy(): void {
		this.doc.defaultView?.clearTimeout(this.leaving);
		this.leaving = 0;
		this.close();
		this.parts?.fade.stop();
		this.stop?.();
		this.stop = null;
		this.parts?.root.remove();
		this.parts = null;
		this.state = null;
		this.placed = null;
		this.settled = false;
		for (const name of BODY_VARS) this.doc.body?.style.removeProperty(name);
	}

	private mount(): Parts {
		this.destroy();
		const { doc } = this;
		const add = (parent: HTMLElement, tag: string, cls: string): HTMLElement => {
			const el = doc.createElement(tag);
			el.className = cls;
			parent.appendChild(el);
			return el;
		};
		const root = add(doc.body, 'div', 'rv-nav');
		root.dataset.ignoreSwipe = 'true';
		const tray = add(root, 'div', 'rv-nav-tray');
		tray.id = TRAY_ID;
		tray.setAttribute('role', 'menu');
		tray.setAttribute('aria-label', 'Return visit navigation');
		const selector = add(root, 'button', 'rv-nav-selector');
		selector.setAttribute('type', 'button');
		selector.setAttribute('aria-haspopup', 'menu');
		selector.setAttribute('aria-expanded', 'false');
		selector.setAttribute('aria-controls', TRAY_ID);
		const icon = add(selector, 'span', 'rv-nav-icon');
		const label = add(selector, 'span', 'rv-nav-label');
		setIcon(add(selector, 'span', 'rv-nav-chevron'), 'chevron-up');

		// Obsidian's own button for the files on the left is gone from our screens. This one takes its place.
		const files = add(root, 'button', 'rv-nav-files');
		files.setAttribute('type', 'button');
		files.setAttribute('aria-label', 'File navigation');
		drawFilesIcon(files);
		files.addEventListener('click', () => {
			this.close();
			this.openFiles();
		});

		selector.addEventListener('click', () => {
			// Anything the capsule opened, it closes. Only from nothing open does it open the tray.
			if (this.open) this.close();
			else if (!this.closePanel()) this.openTray();
		});
		tray.addEventListener('keydown', (event) => this.moveFocus(event));

		const parts = { root, tray, selector, files, fade: new CapsuleFade(root, selector, [files]), icon, label };
		this.parts = parts;
		root.classList.toggle('is-away', this.away);
		writeShift(root, this.shift);
		this.listen();
		this.layout();
		return parts;
	}

	private paintTray(parts: Parts, state: NavState): void {
		if (!parts.tray.firstElementChild) {
			for (const tab of NAV_TABS) {
				const slot = this.doc.createElement('button');
				slot.type = 'button';
				slot.className = 'rv-nav-slot';
				slot.dataset.rvTab = tab.id;
				slot.setAttribute('role', 'menuitem');
				setIcon(slot, tab.icon);
				const text = this.doc.createElement('span');
				text.className = 'rv-nav-word';
				slot.appendChild(text);
				slot.addEventListener('click', () => {
					const now = this.state;
					this.close(false, tab.id);
					if (now) this.pick(tab.id, now);
				});
				parts.tray.appendChild(slot);
			}
		}
		for (const tab of NAV_TABS) this.paintWord(parts.tray, tab, state.echo?.[tab.id] ?? null);
		const lit = navHighlight(state.surface, state.on);
		for (const slot of this.slots()) {
			const id = slot.dataset.rvTab;
			const on = lit.some((tab) => tab === id);
			slot.classList.toggle('is-on', on);
			if (on) slot.setAttribute('aria-current', id === state.surface ? 'page' : 'true');
			else slot.removeAttribute('aria-current');
		}
		if (state.accent) parts.tray.style.setProperty('--rv-nav-accent', state.accent);
		else parts.tray.style.removeProperty('--rv-nav-accent');
	}

	private paintWord(tray: HTMLElement, tab: NavTab, echo: DockEcho | null): void {
		const slot = tray.querySelector<HTMLElement>(`[data-rv-tab="${tab.id}"]`);
		const text = slot?.querySelector<HTMLElement>('.rv-nav-word');
		if (!slot || !text) return;
		const word = echo?.label ?? tab.label;
		if (text.dataset.rvWord !== word) {
			text.dataset.rvWord = word;
			text.textContent = word;
		}
		paintArrow(text, echo?.arrow ?? null);
		slot.setAttribute('aria-label', echo ? `${tab.label}, ${echo.spoken ?? echo.label}` : tab.label);
	}

	private slots(): HTMLElement[] {
		return Array.from(this.parts?.tray.querySelectorAll<HTMLElement>('.rv-nav-slot') ?? []);
	}

	private openTray(): void {
		const parts = this.parts;
		if (!parts || this.open || this.away) return;
		this.layout();
		this.open = true;
		parts.root.classList.remove(HANDOFF_CLASS);
		parts.root.classList.add('is-open');
		this.doc.body.classList.add(OPEN_CLASS);
		parts.selector.setAttribute('aria-expanded', 'true');
		this.doc.addEventListener('keydown', this.onKey, true);
		const slots = this.slots();
		(slots.find((slot) => slot.classList.contains('is-on')) ?? slots[0])?.focus({ preventScroll: true });
	}

	private close(refocus = false, picked: NavTabId | null = null): void {
		if (!this.open) return;
		this.open = false;
		this.doc.removeEventListener('keydown', this.onKey, true);
		this.doc.body.classList.remove(OPEN_CLASS);
		const parts = this.parts;
		if (parts) {
			parts.root.classList.remove('is-open');
			// Filter and Sort open in the same place. The tray does not sink away under them.
			if (picked === 'filter' || picked === 'sort') this.handOff(parts.root);
			parts.selector.setAttribute('aria-expanded', 'false');
			if (refocus) parts.selector.focus({ preventScroll: true });
			else (this.slots().find((slot) => slot === this.doc.activeElement))?.blur();
		}
		this.closed(picked);
	}

	private readonly onKey = (event: KeyboardEvent): void => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		this.close(true);
	};

	private moveFocus(event: KeyboardEvent): void {
		const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		if (!step) return;
		const slots = this.slots();
		const at = slots.findIndex((slot) => slot === this.doc.activeElement);
		event.preventDefault();
		slots[(at + step + slots.length) % slots.length]?.focus({ preventScroll: true });
	}

	private listen(): void {
		const view = this.doc.defaultView;
		if (!view) return;
		const update = (): void => this.schedule();
		const visual = view.visualViewport;
		view.addEventListener('resize', update);
		view.addEventListener('orientationchange', update);
		for (const name of KEYBOARD_EVENTS) view.addEventListener(name, update);
		visual?.addEventListener('resize', update);
		visual?.addEventListener('scroll', update);
		this.stop = () => {
			view.cancelAnimationFrame?.(this.frame);
			view.clearTimeout(this.timer);
			this.frame = 0;
			view.removeEventListener('resize', update);
			view.removeEventListener('orientationchange', update);
			for (const name of KEYBOARD_EVENTS) view.removeEventListener(name, update);
			visual?.removeEventListener('resize', update);
			visual?.removeEventListener('scroll', update);
		};
	}

	/** Once on the next frame, and once more after a rotation has settled. */
	private schedule(): void {
		const view = this.doc.defaultView;
		if (!view || !this.parts) return;
		if (!this.frame) {
			this.frame = view.requestAnimationFrame(() => {
				this.frame = 0;
				this.layout();
			});
		}
		view.clearTimeout(this.timer);
		this.timer = view.setTimeout(() => {
			this.layout();
			this.settled = true;
		}, SETTLE_MS);
	}

	private layout(): void {
		const parts = this.parts;
		const view = this.doc.defaultView;
		if (!parts || !view) return;
		const { innerWidth: width, innerHeight: height } = view;
		if (this.tallest.width !== width) this.tallest = { width, height };
		else this.tallest.height = Math.max(this.tallest.height, height);
		const typing = this.doc.activeElement?.matches(EDITABLE) === true;
		const seen = typing ? keyboardInset(this.tallest.height, height, view.visualViewport) : { open: false, inset: 0 };
		const native = nativeKeyboardPx(this.doc);
		const keyboard = { open: seen.open || native > 0, inset: Math.max(seen.inset, native) };
		parts.root.classList.toggle('is-typing', keyboard.open);
		if (keyboard.open) {
			// The content keeps its place. Only the strip, search or sort, sits on the keyboard.
			this.close();
			this.placed = null;
			this.setVar('--rv-nav-strip', keyboard.inset + 8);
			this.setVar('--rv-nav-strip-right', KEYBOARD_X_ROOM);
			return;
		}
		const { selector, tray, band } = navGeometry(width, this.icons());
		const content = navContent(selector.width);
		this.setMotion(parts.selector, view, { screen: width, width: selector.width, bottom: selector.bottom });
		const px = (el: HTMLElement, name: string, value: number): void => {
			if (el.style.getPropertyValue(name) !== `${value}px`) el.style.setProperty(name, `${value}px`);
		};
		px(parts.selector, 'right', selector.right);
		px(parts.selector, 'bottom', selector.bottom);
		px(parts.selector, 'width', selector.width);
		px(parts.selector, 'height', selector.height);
		px(parts.selector, '--rv-nav-pad', content.pad);
		parts.selector.classList.toggle('is-short', !content.chevron);
		parts.selector.classList.toggle('is-round', !content.label);
		px(parts.tray, 'left', tray.side);
		px(parts.tray, 'right', tray.side);
		px(parts.tray, 'bottom', tray.bottom);
		this.setVar('--rv-nav-band', band);
		this.setVar('--rv-nav-side', tray.side);
		this.setVar('--rv-nav-strip', tray.bottom);
		this.setVar('--rv-nav-strip-right', tray.side);
	}

	/**
	 * Picks the motion before the new width is written. A repeat of the same
	 * layout leaves a running motion alone. A first appearance, a new screen
	 * size, and Reduce Motion get none.
	 */
	private setMotion(el: HTMLElement, view: Window, next: { screen: number; width: number; bottom: number }): void {
		const before = this.placed;
		const samePlace = before != null && before.screen === next.screen && before.bottom === next.bottom;
		if (samePlace && before.width === next.width) return;
		this.placed = next;
		el.classList.remove(...MOTION);
		if (!samePlace || !this.settled || view.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
		el.classList.add(next.width < before.width ? 'is-shrinking' : 'is-growing');
	}

	private setVar(name: typeof BODY_VARS[number], value: number): void {
		const { style } = this.doc.body;
		if (style.getPropertyValue(name) !== `${value}px`) style.setProperty(name, `${value}px`);
	}
}
