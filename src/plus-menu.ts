/**
 * Adds "Return visit" to Obsidian's own + menu on iOS.
 *
 * `app.mobileNavbar.createNewMenu` is not public API. Everything here is shape
 * checked, a failure leaves the native menu as it was, and deleting this file
 * and its three uses in main.ts and settings-tab.ts removes the feature.
 */

export type PlusMenuState = 'active' | 'unavailable' | 'off' | 'not-ios';

export interface PlusMenuStatus {
	state: PlusMenuState;
	/** Refresh methods this Obsidian version has. Empty when none was found. */
	refreshers: string[];
	lastError: string;
}

export interface PlusMenuHost {
	ios(): boolean;
	enabled(): boolean;
	/** `app.mobileNavbar`, unchecked. */
	navbar(): unknown;
	/** `app.nativeChrome`, unchecked. Obsidian 1.16 and later. */
	nativeChrome(): unknown;
	createNewRv(): void;
	/** The answer of `offersCreate` changed after a menu was built. */
	changed?(): void;
}

type CreateMenu = (this: unknown, ...args: unknown[]) => unknown;
type Navbar = Record<string, unknown> & { createNewMenu: CreateMenu };

interface Patch {
	navbar: Navbar;
	original: CreateMenu;
	wrapper: CreateMenu;
	/** The original was an own property, not inherited from the class. */
	own: boolean;
	/** False makes a wrapper that could not be removed a plain pass-through. */
	live: boolean;
}

/** Names that can only mean "rebuild the cached menus". Generic ones like `update` are not called. */
export const MENU_REFRESHERS = ['refreshBarMenus', 'refreshBarMenu', 'refreshMenus', 'refreshNewMenu', 'updateBarMenus', 'updateMenus', 'rebuildMenus'] as const;

function errorText(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

function isNavbar(value: unknown): value is Navbar {
	return value != null && typeof value === 'object' && typeof (value as { createNewMenu?: unknown }).createNewMenu === 'function';
}

function call(target: object, name: string, ...args: unknown[]): boolean {
	const method = (target as Record<string, unknown>)[name];
	if (typeof method !== 'function') return false;
	(method as CreateMenu).apply(target, args);
	return true;
}

export class PlusMenuHook {
	private patch: Patch | null = null;
	private state: PlusMenuState = 'off';
	private refreshers: string[] = [];
	private lastError = '';
	/** The last menu came out without our item. */
	private missed = false;
	private destroyed = false;
	/** Shared by every patch, so turning the setting off and on cannot add a second item. */
	private readonly seen = new WeakSet<object>();

	constructor(private readonly host: PlusMenuHost) {}

	status(): PlusMenuStatus {
		return { state: this.state, refreshers: [...this.refreshers], lastError: this.lastError };
	}

	/** Obsidian's + menu can start a return visit. When this is false, something else has to. */
	offersCreate(): boolean {
		return this.state === 'active' && !this.missed;
	}

	/** Match the setting. Safe to call on every settings save and layout change. */
	sync(): void {
		if (this.destroyed) return;
		try {
			if (!this.host.ios()) {
				this.release();
				this.state = 'not-ios';
				return;
			}
			if (!this.host.enabled()) {
				this.release();
				this.state = 'off';
				return;
			}
			const navbar = this.host.navbar();
			if (!isNavbar(navbar)) {
				this.release();
				this.state = 'unavailable';
				return;
			}
			this.install(navbar);
			this.state = 'active';
		} catch (error) {
			this.lastError = errorText(error);
			this.state = 'unavailable';
		}
	}

	/** Plugin unload. */
	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		try {
			this.release();
		} catch (error) {
			this.lastError = errorText(error);
		}
		this.state = 'off';
	}

	private install(navbar: Navbar): void {
		const current = this.patch;
		if (current?.navbar === navbar) {
			// Another plugin wrapped ours, so ours is still in the chain. Wake it up.
			if (current.live) return;
			current.live = true;
			this.refresh(navbar);
			return;
		}
		this.release();
		this.lastError = '';
		this.missed = false;
		const original = navbar.createNewMenu;
		const patch: Patch = {
			navbar,
			original,
			own: Object.prototype.hasOwnProperty.call(navbar, 'createNewMenu'),
			live: true,
			wrapper: original,
		};
		const append = (menu: unknown): void => { this.append(patch, menu); };
		patch.wrapper = function (this: unknown, ...args: unknown[]): unknown {
			// Outside any try: a native failure has to surface exactly as it would without us.
			const menu = original.apply(this, args);
			append(menu);
			return menu;
		};
		navbar.createNewMenu = patch.wrapper;
		this.patch = patch;
		this.refresh(navbar);
	}

	private release(): void {
		const patch = this.patch;
		if (!patch) return;
		const wasLive = patch.live;
		patch.live = false;
		if (patch.navbar.createNewMenu === patch.wrapper) {
			if (patch.own) patch.navbar.createNewMenu = patch.original;
			else Reflect.deleteProperty(patch.navbar, 'createNewMenu');
			this.patch = null;
		}
		if (wasLive) this.refresh(patch.navbar);
	}

	private append(patch: Patch, menu: unknown): void {
		try {
			if (this.destroyed || !patch.live || !this.host.enabled()) return;
			if (menu == null || typeof menu !== 'object' || typeof (menu as { addItem?: unknown }).addItem !== 'function') {
				this.lastError = 'createNewMenu did not return a menu.';
				this.setMissed(true);
				return;
			}
			if (this.seen.has(menu)) return;
			// Marked first: a menu that threw halfway must not get a second item.
			this.seen.add(menu);
			let added: object | null = null;
			call(menu, 'addItem', (item: object) => {
				added = item;
				call(item, 'setTitle', 'Return visit');
				call(item, 'setIcon', 'user-plus');
				call(item, 'onClick', () => {
					if (!this.destroyed && this.host.enabled()) this.host.createNewRv();
				});
			});
			if (added) keepOnTop(menu, added, () => this.drawnByApp(menu));
			this.setMissed(false);
		} catch (error) {
			this.lastError = errorText(error);
			this.setMissed(true);
		}
	}

	/** The iPhone app draws this menu, not the page. The same two questions Obsidian asks before it hands one over. */
	private drawnByApp(menu: object): boolean {
		try {
			const chrome = this.host.nativeChrome() as { isShown?: () => unknown } | null | undefined;
			return !!(menu as { useNativeMenu?: unknown }).useNativeMenu && typeof chrome?.isShown === 'function' && !!chrome.isShown();
		} catch {
			return false;
		}
	}

	private setMissed(missed: boolean): void {
		if (this.missed === missed) return;
		this.missed = missed;
		this.host.changed?.();
	}

	/** Obsidian may keep a built menu. Ask it to build a new one. */
	private refresh(navbar: Navbar): void {
		this.refreshers = [];
		// 1.16 keeps the one real method on `nativeChrome.menus`, not on the bar.
		const menus = (this.host.nativeChrome() as { menus?: unknown } | null | undefined)?.menus;
		for (const target of [navbar, menus]) {
			if (target == null || typeof target !== 'object') continue;
			for (const name of MENU_REFRESHERS) {
				try {
					if (typeof (target as Record<string, unknown>)[name] !== 'function') continue;
					this.refreshers.push(name);
					call(target, name);
				} catch (error) {
					this.lastError = `${name}: ${errorText(error)}`;
				}
			}
		}
	}
}

/**
 * The section the page draws first: the first listed one that has an item in it,
 * then the first named one. Items without a section come last unless '' is listed.
 */
function firstSection(others: readonly unknown[], sections: unknown): string {
	const names = others
		.map((entry) => (entry as { section?: unknown } | null)?.section)
		.filter((name): name is string => typeof name === 'string');
	const order = Array.isArray(sections) ? sections.filter((name): name is string => typeof name === 'string') : [];
	return order.find((name) => names.includes(name)) ?? names.find((name) => name !== '') ?? '';
}

/** Takes the item out of the menu's list. Null when the list is not one we know. */
function takeOut(menu: object, item: object): unknown[] | null {
	const items = (menu as { items?: unknown[] }).items;
	if (!Array.isArray(items)) return null;
	const at = items.indexOf(item);
	if (at < 0) return null;
	items.splice(at, 1);
	return items;
}

/** To the top of a menu drawn in the page: first in the group that is already first. */
function placeFirst(menu: object, item: object): void {
	const others = takeOut(menu, item);
	if (!others) return;
	try {
		const section = firstSection(others, (menu as { sections?: unknown }).sections);
		if ((item as { section?: unknown }).section !== section) call(item, 'setSection', section);
	} finally {
		others.unshift(item);
	}
}

function placeLast(menu: object, item: object): void {
	takeOut(menu, item)?.push(item);
}

/**
 * Keeps the item on top of the menu, whoever draws it.
 *
 * In the page the first item is on top. The iPhone app gets the same list, but
 * draws it with the first item nearest the button. The + is at the bottom of
 * the screen and its menu opens upward, so there the last item is on top.
 *
 * Obsidian and other plugins may add items after ours, so the place is taken
 * again at each draw. Nothing moves after that: the app answers a tap with the
 * item's number in the list, so a later move would open the wrong thing.
 */
function keepOnTop(menu: object, item: object, native: () => boolean): void {
	const place = (): void => {
		try { (native() ? placeLast : placeFirst)(menu, item); } catch { /* The item stays where the menu put it. */ }
	};
	place();
	const methods = menu as Record<string, unknown>;
	for (const name of ['showAtPosition', 'showAtMouseEvent']) {
		const original = methods[name];
		if (typeof original !== 'function') continue;
		methods[name] = function (this: unknown, ...args: unknown[]): unknown {
			place();
			return (original as CreateMenu).apply(this, args);
		};
	}
	const sort = methods.sort;
	if (typeof sort !== 'function') return;
	methods.sort = function (this: unknown, ...args: unknown[]): unknown {
		place();
		// Sorting puts whole groups in order, so last in the list is not last after it.
		// Ours sits the sort out, which also keeps it from making a group of its own.
		if (!native() || !takeOut(menu, item)) return (sort as CreateMenu).apply(this, args);
		try {
			return (sort as CreateMenu).apply(this, args);
		} finally {
			// Sorting may have made a new list.
			const { items } = menu as { items?: unknown };
			if (Array.isArray(items)) items.push(item);
		}
	};
}
