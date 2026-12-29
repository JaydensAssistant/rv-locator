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
	createNewRv(): void;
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

const SECTION = 'rv-locator';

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
	private destroyed = false;
	/** Shared by every patch, so turning the setting off and on cannot add a second item. */
	private readonly seen = new WeakSet<object>();

	constructor(private readonly host: PlusMenuHost) {}

	status(): PlusMenuStatus {
		return { state: this.state, refreshers: [...this.refreshers], lastError: this.lastError };
	}

	/** Match the setting. Safe to call on every settings save. */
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
				return;
			}
			if (this.seen.has(menu)) return;
			// Marked first: a menu that threw halfway must not get a second item.
			this.seen.add(menu);
			call(menu, 'addItem', (item: object) => {
				call(item, 'setTitle', 'Return visit');
				call(item, 'setIcon', 'user-plus');
				call(item, 'setSection', SECTION);
				call(item, 'onClick', () => {
					if (!this.destroyed && this.host.enabled()) this.host.createNewRv();
				});
			});
		} catch (error) {
			this.lastError = errorText(error);
		}
	}

	/** Obsidian may keep a built menu. Ask it to build a new one. */
	private refresh(navbar: Navbar): void {
		this.refreshers = [];
		for (const name of MENU_REFRESHERS) {
			try {
				if (typeof navbar[name] !== 'function') continue;
				this.refreshers.push(name);
				call(navbar, name);
			} catch (error) {
				this.lastError = `${name}: ${errorText(error)}`;
			}
		}
	}
}

/** The line under the setting. */
export function plusMenuStatusText(status: PlusMenuStatus): string {
	const base = {
		active: 'Status: active.',
		unavailable: 'Status: unavailable. This version of Obsidian does not offer the + menu in the expected way.',
		off: 'Status: off.',
		'not-ios': 'Status: not available here. This works only on iPhone and iPad.',
	}[status.state];
	const refresh = status.state === 'active'
		? ` Menu refresh: ${status.refreshers.length > 0 ? status.refreshers.join(', ') : 'none found, restart Obsidian if the item is missing'}.`
		: '';
	return `${base}${refresh}${status.lastError ? ` Last error: ${status.lastError}` : ''}`;
}
