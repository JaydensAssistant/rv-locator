import { ItemView, setIcon, type WorkspaceLeaf } from 'obsidian';
import { armHoverTooltip, armIconTooltip } from './title-fit';
import { glancableCardWidthPx } from './glancable-density';
import { GEOAPIFY_ATTRIBUTION, OSM_ATTRIBUTION } from './constants';
import { paintGlanceFoot } from './glance-foot';
import { appendBadge, mountUrgencyGlyph, pinBadgeRings, snapAbsoluteOrigin, snapFlowBox } from './glancable-view';
import { cardReturnLead } from './schedule';
import { contentBottom, measureBottomChrome, POPUP_MARGIN_PX, readSafeAreaBottom } from './chrome-inset';
import { dropPath, groupPinStacks, latToTileY, layoutIdenticalPins, lonToTileX, mapPressIsClick, pinsToDraw, pinUrgencyZ, popupClearOfChrome, rankPinsFromRenderedList, tapZoomsStack, zoomToRevealPin, type MapPin } from './map-pins';
import { urgencyMark } from './scoring';
import { homeBoxFromPoints, loadTileIndex, noteViewedTile, saveTileIndex, tileIsHome, tileKey, type TileRecord } from './tile-index';
import { autoInk, paintUrgencyInk, parseCssColor, resolvePaintedColor } from './color-math';
import { hostIsHidden } from './hub-surface';
import { shellUnderPx } from './map-shell';
import { LivePosition } from './live-position';
import { requestLocationFix } from './location-fix';
import type { RVLocatorSettings } from './types';

export const MAP_VIEW_TYPE = 'rv-locator-map';

export interface MapHost {
	settings: RVLocatorSettings;
	/** Set just before the map opens. Null centers on the current location. */
	mapFocusPath: string | null;
	listMapPins(): MapPin[];
	/** Hub open. When this returns true, scan between frames instead of inside the card paint. */
	takeDeferredPinScan?(): boolean;
	scanMapPins?(done: (pins: MapPin[]) => void): () => void;
	openMapNote(path: string): void;
	openRoute(path: string): Promise<void>;
	currentMapFix(): { lat: number; lon: number } | null;
	/** Hub stack only. The split map keeps its own fullscreen flag. */
	hubMapIsFullscreen?(): boolean;
	setHubMapFullscreen?(on: boolean): void;
	notifyPin?(path: string): void;
	/** Note/map split: open this RV in the note pane, not a new tab. */
	openSplitNote?(path: string): void;
	notifyMapCleared?(): void;
	/** What a finger did to the map: moved it, used a pin or a button, or tapped plain map. */
	hideSplitMap?(): void;
	promptUrgencyMenu?(path: string, name: string, event: MouseEvent): void;
	/** Paint the Glancable list card into the popup. False when that view is not mounted. */
	paintGlanceCard?(parent: HTMLElement, path: string): boolean;
	/**
	 * Full leaf width. Fullscreen uses this as if no side map were open,
	 * not the list column beside the map.
	 */
	glanceLayoutWidth?(): number;
	/** Full leaf for a base popup, or the note leaf for a note-map popup. */
	popupLeafPx?(noteMap: boolean): number;
	/** Scrollbar that leaf actually reserves. Overlay is 0. */
	popupScrollbarPx?(noteMap: boolean): number;
	/** Re-apply note-map leaf classes after this map leaves fullscreen. */
	keepNoteMapLayout?(): void;
	/** Keep the note-map distance in step with this map's GPS fix. */
	rememberLiveFix?(fix: { lat: number; lon: number } | null): void;
	tileCacheEpoch?: number;
	attachMap?(canvas: { refresh(): void; reloadPins?(): void; fullscreenChanged?(): void; releaseTouches?(): void; focus(path: string | null, center: boolean, source?: 'follow' | 'card'): void }): () => void;
}

const TILE = 256;
/** The longest scale bar on the iPhone's one line under the native row: 80% of 48px. */
const SCALE_LINE_PX = 38.4;
/** What keeps its own tap on a full screen pin's card: the name, a date, the return line, a badge. The rest opens the visit. */
const FULL_CARD_CONTROL = 'a, button, [role="link"], .is-action, .rv-locator-card-actions';
/** Waits before a failed tile is asked for again. */
const TILE_RETRY_MS = [2_000, 6_000, 15_000] as const;

/**
 * Embedded OpenStreetMap raster map. No API key and no Geoapify basemap.
 * Turn-by-turn routing is intentionally not built; the route badge stays a later hook.
 */
export class RvMapView extends ItemView {
	private centerLat = 28.54;
	private centerLon = -81.38;
	private zoom = 13;
	private pins: MapPin[] = [];
	private user: { lat: number; lon: number } | null = null;
	private stage: HTMLElement | null = null;
	private pinLayer: HTMLElement | null = null;
	private position: LivePosition | null = null;
	/** The first fix centers the map. A later one only moves the dot. */
	private userCentered = false;
	private drag: { x: number; y: number; lat: number; lon: number; moved: boolean } | null = null;
	private press: { x: number; y: number } | null = null;
	/** The last press began on the pin's card. */
	private cardPressed = false;
	private detachPress: (() => void) | null = null;
	/** Forget every finger. Set while the stage is bound. */
	private releaseTouches: (() => void) | null = null;
	private paintQueued = 0;
	private layoutQueued = false;
	private tileRetries = new Map<string, number>();
	private tileTimers = new Map<string, number>();
	private selectedPath: string | null = null;
	private detachMap: (() => void) | null = null;
	private stageObserver: ResizeObserver | null = null;
	/** True after a paint that used the stage's real box. A later 0-size paint keeps that frame. */
	private laidOut = false;
	private tileImgs = new Map<string, HTMLImageElement>();
	private tileBacks = new Map<string, HTMLElement>();
	private tileSrc = new Map<string, string>();
	private settleEl: HTMLElement | null = null;
	private settleZ = -1;
	private settleCx = 0;
	private settleCy = 0;
	private settleTile = 256;
	/** The tiles the settle layer holds, so an unchanged set is moved, not cloned again. */
	private settleKey = '';
	private settleW = 0;
	private settleH = 0;
	private popupPanned = false;
	private lastPlaced: { pin: MapPin; point: { x: number; y: number } }[] = [];
	private tileIndex: TileRecord[] = loadTileIndex();
	private tileEpoch = -1;
	/** Fullscreen pin tap only. Card taps and split taps never set this. */
	private popupPath: string | null = null;
	private flashPath: string | null = null;
	private flashUntil = 0;
	/** pointerup and click both arrive for one tap. A zoom ignores every follow-up for a moment so the click cannot open a card. */
	private pinTapStamp = 0;
	private pinTapPath = '';
	private pinTapKind: '' | 'zoom' | 'open' = '';
	/** This map only. The hub stack and the split leaf do not share it. */
	private mapFullscreen = false;
	private fullscreenScope: 'hub' | 'split' = 'split';
	/** Card order for this hub. Null until the view publishes the rendered list. */
	private renderedPaths: readonly string[] | null = null;
	private cancelPinScan: (() => void) | null = null;
	private scaleEl: HTMLElement | null = null;
	private scaleBarEl: HTMLElement | null = null;

	constructor(leaf: WorkspaceLeaf, private host: MapHost) {
		super(leaf);
	}

	/**
	 * Class-field initializers do not run when the hub map is built from the
	 * prototype. Every field the constructor would set is assigned here.
	 */
	bindHost(host: MapHost, scope: 'hub' | 'split'): void {
		this.host = host;
		this.centerLat = 28.54;
		this.centerLon = -81.38;
		this.zoom = 13;
		this.pins = [];
		this.user = null;
		this.stage = null;
		this.pinLayer = null;
		this.position?.stop();
		this.position = null;
		this.userCentered = false;
		this.drag = null;
		this.press = null;
		this.detachPress?.();
		this.detachPress = null;
		this.releaseTouches = null;
		this.paintQueued = 0;
		this.layoutQueued = false;
		this.tileRetries = new Map();
		this.tileTimers = new Map();
		this.settleKey = '';
		this.settleW = 0;
		this.settleH = 0;
		this.settleQueued = false;
		this.laidOut = false;
		this.selectedPath = null;
		this.detachMap = null;
		this.stageObserver = null;
		this.tileImgs = new Map();
		this.tileBacks = new Map();
		this.tileSrc = new Map();
		this.settleEl = null;
		this.settleZ = -1;
		this.settleCx = 0;
		this.settleCy = 0;
		this.settleTile = 256;
		this.popupPanned = false;
		this.lastPlaced = [];
		this.tileIndex = loadTileIndex();
		this.tileEpoch = -1;
		this.popupPath = null;
		this.flashPath = null;
		this.flashUntil = 0;
		this.pinTapStamp = 0;
		this.pinTapPath = '';
		this.pinTapKind = '';
		this.mapFullscreen = false;
		this.fullscreenScope = scope;
		this.renderedPaths = null;
		this.scaleEl = null;
		this.scaleBarEl = null;
	}

	getViewType(): string {
		return MAP_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Map';
	}

	getIcon(): 'earth' {
		return 'earth';
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('rv-map');
		this.stage = this.contentEl.createDiv('rv-map-stage');
		this.stage.dataset.ignoreSwipe = 'true';
		const bar = this.stage.createDiv('rv-map-bar');
		const fullscreen = bar.createEl('button', {
			cls: 'rv-map-fullscreen',
			attr: { type: 'button', 'aria-label': 'Full screen' },
		});
		armIconTooltip(fullscreen, 'Full screen');
		setIcon(fullscreen, 'expand');
		const locate = bar.createEl('button', { attr: { type: 'button', 'aria-label': 'My location' } });
		armIconTooltip(locate, 'My location');
		setIcon(locate, 'locate');
		const fit = bar.createEl('button', { attr: { type: 'button', 'aria-label': 'Show all' } });
		armIconTooltip(fit, 'Show all');
		setIcon(fit, 'maximize');
		fullscreen.addEventListener('click', () => {
			this.setFullscreen(!this.isFullscreen());
		});
		locate.addEventListener('click', () => this.locateMe());
		fit.addEventListener('click', () => this.fitAll());
		const hide = bar.createEl('button', {
			cls: 'rv-map-hide',
			attr: { type: 'button', 'aria-label': 'Hide map' },
		});
		armIconTooltip(hide, 'Hide map');
		setIcon(hide, 'chevron-down');
		hide.addEventListener('click', () => this.host.hideSplitMap?.());
		this.pinLayer = this.stage.createDiv('rv-map-pins');
		this.stage.createDiv({ cls: 'rv-map-unavailable', text: 'Map unavailable. Check your connection.' });
		const scale = this.stage.createDiv('rv-map-scale');
		this.scaleBarEl = scale.createSpan('rv-map-scale-bar');
		this.scaleEl = scale.createSpan({ cls: 'rv-map-scale-label', text: '' });
		const credit = this.stage.createDiv('rv-map-credit');
		const osm = credit.createEl('a', {
			text: OSM_ATTRIBUTION,
			href: 'https://www.openstreetmap.org/copyright',
		});
		osm.setAttr('rel', 'noopener');
		osm.setAttr('target', '_blank');
		credit.createSpan({ text: ' · ' });
		const geo = credit.createEl('a', {
			text: GEOAPIFY_ATTRIBUTION,
			href: 'https://www.geoapify.com/',
		});
		geo.setAttr('rel', 'noopener');
		geo.setAttr('target', '_blank');
		this.pins = this.pinsInRenderedOrder();
		this.user = this.host.currentMapFix();
		this.centerOnOpen();
		this.bindStage();
		this.watchStageSize();
		this.paint();
		this.watchLocation();
		this.syncFullscreen();
		this.detachMap = this.host.attachMap?.({
			refresh: () => { this.recenter(); },
			reloadPins: () => { this.reloadPins(); },
			releaseTouches: () => { this.releaseTouches?.(); },
			fullscreenChanged: () => {
				this.releaseTouches?.();
				this.syncFullscreen();
				this.repaintAfterLayout();
			},
			focus: (path, center, source) => { this.focusPath(path, center, source); },
		}) ?? null;
	}

	async onClose(): Promise<void> {
		this.position?.stop();
		this.position = null;
		this.detachPress?.();
		this.detachPress = null;
		this.releaseTouches = null;
		this.dropQueuedPaint();
		for (const timer of this.tileTimers.values()) window.clearTimeout(timer);
		this.tileTimers.clear();
		this.detachMap?.();
		this.detachMap = null;
		this.cancelPinScan?.();
		this.cancelPinScan = null;
		this.stageObserver?.disconnect();
		this.stageObserver = null;
	}

	/** Hub asked the map to center a pin, or only to highlight it. */
	focusPath(path: string | null, center: boolean, source: 'follow' | 'card' = 'follow'): void {
		this.selectedPath = path;
		if (source === 'card') this.popupPath = null;
		const pin = path ? this.pins.find((item) => item.path === path) : null;
		if (pin && center) {
			this.centerLat = pin.lat;
			this.centerLon = pin.lon;
			if (source === 'card') {
				this.zoom = zoomToRevealPin(this.zoom);
				this.flashPath = path;
				this.flashUntil = Date.now() + 1600;
				this.clearPinFlash(this.flashUntil);
			} else {
				this.zoom = Math.max(this.zoom, 15);
			}
		}
		this.paint();
		this.settleFrame();
	}

	/** Card list order for this hub. Rank is the index in that array. */
	applyRenderedOrder(paths: readonly string[]): void {
		this.renderedPaths = paths;
		if (this.host.takeDeferredPinScan?.() && this.host.scanMapPins) {
			this.cancelPinScan?.();
			this.cancelPinScan = this.host.scanMapPins((pins) => {
				this.cancelPinScan = null;
				this.pins = rankPinsFromRenderedList(pins, this.renderedPaths ?? paths);
				this.paint();
			});
			return;
		}
		this.pins = this.pinsInRenderedOrder();
		this.paint();
	}

	/** Remeasure after the embed or fullscreen layout settles, and on resize. */
	invalidateSize(): void {
		this.repaintAfterLayout();
	}

	private pinsInRenderedOrder(): MapPin[] {
		const pins = this.host.listMapPins();
		if (this.contentEl?.classList.contains('rv-note-map')) return pins;
		const order = this.renderedPaths;
		if (!order) return pins;
		return rankPinsFromRenderedList(pins, order);
	}

	private isFullscreen(): boolean {
		if (this.fullscreenScope === 'hub') return this.host.hubMapIsFullscreen?.() === true;
		return this.mapFullscreen === true;
	}

	/** Full screen stays on the map that was toggled. */
	private setFullscreen(on: boolean): void {
		if (this.fullscreenScope === 'hub') this.host.setHubMapFullscreen?.(on);
		else this.mapFullscreen = on;
		this.syncFullscreen();
		this.keepSplitMapFrame();
		this.paint();
		this.repaintAfterLayout();
	}

	/**
	 * Fullscreen leaves the note unmeasured. The class is applied only by the
	 * note host, and only while that note still has the map. The leaf that
	 * holds a handed hub map is not this frame.
	 */
	private keepSplitMapFrame(): void {
		if (this.fullscreenScope !== 'split') return;
		this.host.keepNoteMapLayout?.();
	}

	/** Drop the pin outline when the same 1600ms card flash would end. */
	private clearPinFlash(until: number): void {
		if (typeof window === 'undefined') return;
		window.setTimeout(() => {
			if (this.flashUntil !== until) return;
			const layer = this.pinLayer;
			if (!layer || typeof layer.querySelectorAll !== 'function') return;
			layer.querySelectorAll('.rv-pin-flash').forEach((node) => node.classList.remove('rv-pin-flash'));
		}, 1600);
	}

	/** Layout from the fullscreen class is not settled on the same turn. */
	private repaintAfterLayout(): void {
		if (this.layoutQueued) return;
		this.layoutQueued = true;
		const paint = (): void => {
			this.layoutQueued = false;
			this.keepSplitMapFrame();
			this.paint();
		};
		const raf = typeof requestAnimationFrame === 'function'
			? requestAnimationFrame
			: ((fn: FrameRequestCallback): number => {
				fn(0);
				return 0;
			});
		raf(() => { raf(() => paint()); });
	}

	private watchStageSize(): void {
		const stage = this.stage;
		if (!stage || typeof ResizeObserver === 'undefined') return;
		let frame = 0;
		const cancel = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (): void => {};
		this.stageObserver = new ResizeObserver(() => {
			if (frame) cancel(frame);
			frame = rafOrNow(() => { this.invalidateSize(); });
		});
		this.stageObserver.observe(stage);
	}

	private syncFullscreen(): void {
		const on = this.isFullscreen();
		this.contentEl.toggleClass('is-fullscreen', on);
		const button = this.contentEl.querySelector('.rv-map-fullscreen');
		if (!(button instanceof HTMLElement)) return;
		const label = on ? 'Exit full screen' : 'Full screen';
		button.setAttr('aria-label', label);
		armIconTooltip(button, label);
		button.empty();
		setIcon(button, on ? 'shrink' : 'expand');
	}

	/** Snooze and priority change the pin color without moving the camera. */
	private reloadPins(): void {
		this.pins = this.pinsInRenderedOrder();
		this.paint();
	}

	/** Called when an already-open map is asked to center again. */
	recenter(): void {
		this.pins = this.pinsInRenderedOrder();
		this.user = this.host.currentMapFix() ?? this.user;
		this.centerOnOpen();
		this.syncFullscreen();
		this.paint();
		this.settleFrame();
	}

	/** One more paint after layout, so a recenter is not stuck on the grey frame. */
	private settleQueued = false;

	private settleFrame(): void {
		if (this.settleQueued) return;
		this.settleQueued = true;
		const win = this.stage?.ownerDocument.defaultView;
		const run = (): void => {
			this.settleQueued = false;
			this.keepSplitMapFrame();
			this.paint();
		};
		if (win?.requestAnimationFrame) win.requestAnimationFrame(() => { win.requestAnimationFrame(run); });
		else run();
	}

	private centerOnOpen(): void {
		const focus = this.host.mapFocusPath;
		const pin = focus ? this.pins.find((item) => item.path === focus) : null;
		if (pin) {
			this.centerLat = pin.lat;
			this.centerLon = pin.lon;
			this.zoom = 15;
			return;
		}
		if (this.user) {
			this.centerLat = this.user.lat;
			this.centerLon = this.user.lon;
			this.zoom = 14;
		}
	}

	private watchLocation(): void {
		if (this.host.settings.distanceTest) return;
		this.position ??= new LivePosition(this.stage?.ownerDocument?.defaultView ?? window, (state) => {
			if (state.fix) this.applyUserFix(state.fix);
		}, () => this.stage?.isConnected === true && !hostIsHidden(this.stage) && this.stage.ownerDocument?.hidden !== true);
		this.position.start();
	}

	private applyUserFix(fix: { lat: number; lon: number }): void {
		this.user = fix;
		this.host.rememberLiveFix?.(this.user);
		if (!this.host.mapFocusPath && !this.userCentered) {
			this.centerLat = this.user.lat;
			this.centerLon = this.user.lon;
		}
		this.userCentered = true;
		this.paint();
	}

	private bindStage(): void {
		const stage = this.stage;
		if (!stage) return;
		stage.tabIndex = 0;
		const pointers = new Map<number, { x: number; y: number }>();
		let pinchZoom: number | null = null;
		let pinchDistance = 0;
		/** Two fingers were down since the last first finger. The lift that ends it is not a tap. */
		let pinched = false;
		const forget = (): void => {
			pointers.clear();
			this.drag = null;
			this.press = null;
			pinchZoom = null;
			pinchDistance = 0;
			pinched = false;
			stage.removeClass('is-grabbing');
		};
		this.releaseTouches = forget;
		/** One finger is up. A pinch that keeps a finger goes on as a pan from there. */
		const lift = (event: PointerEvent): void => {
			if (!pointers.delete(event.pointerId) || pointers.size >= 2) return;
			pinchZoom = null;
			pinchDistance = 0;
			const left = [...pointers.values()][0];
			if (left && pinched) this.drag = { x: left.x, y: left.y, lat: this.centerLat, lon: this.centerLon, moved: true };
		};
		const onControl = (event: Event): boolean => event.target instanceof Element
			&& event.target.closest('.rv-map-pin, .rv-map-card, .rv-map-cluster, .rv-map-bar, .rv-map-credit, .rv-map-scale') != null;
		stage.addEventListener('pointerdown', (event) => {
			this.cardPressed = event.target instanceof Element && event.target.closest('.rv-map-card') != null;
		}, true);
		stage.addEventListener('pointerdown', (event) => {
			if (event.button > 0) return;
			// The first finger of a touch. Any finger still listed never told us it left.
			if (event.isPrimary) forget();
			this.press = { x: event.clientX, y: event.clientY };
			if (onControl(event)) return;
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			if (pointers.size >= 2) {
				this.drag = null;
				pinched = true;
				pinchZoom = this.zoom;
				pinchDistance = pointerSpan(pointers);
				return;
			}
			this.drag = { x: event.clientX, y: event.clientY, lat: this.centerLat, lon: this.centerLon, moved: false };
		});
		stage.addEventListener('pointermove', (event) => {
			if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			if (pointers.size >= 2 && pinchZoom != null && pinchDistance > 0) {
				const ratio = pointerSpan(pointers) / pinchDistance;
				if (ratio > 0) this.setZoom(pinchZoom + Math.log2(ratio), false);
				return;
			}
			if (!this.drag) return;
			const dx = event.clientX - this.drag.x;
			const dy = event.clientY - this.drag.y;
			if (!this.drag.moved) {
				if (mapPressIsClick(dx, dy, 8)) return;
				this.drag.moved = true;
				stage.addClass('is-grabbing');
			}
			const scale = TILE * 2 ** this.zoom;
			this.centerLon = this.drag.lon - (dx / scale) * 360;
			const startY = latToTileY(this.drag.lat, this.zoom);
			const nextY = startY - dy / TILE;
			this.centerLat = tileYToLat(nextY, this.zoom);
			this.queuePaint();
		});
		stage.addEventListener('pointerup', (event) => {
			lift(event);
			if (pointers.size > 0) return;
			if (pinched) {
				forget();
				return;
			}
			const drag = this.drag;
			this.drag = null;
			stage.removeClass('is-grabbing');
			const target = event.target instanceof Element ? event.target : null;
			const cardControl = target?.closest('.rv-map-card a, .rv-map-card button') != null;
			if (!cardControl && event.button <= 0 && (!drag || !drag.moved)) {
				const hit = this.pinHitAt(event.clientX, event.clientY, target);
				if (hit && this.pinLayer) {
					this.activatePin(hit.pin, hit.point, this.lastPlaced, this.pinLayer, hit.button);
					return;
				}
			}
			if (!drag || drag.moved) return;
			if (this.isFullscreen()) {
				if (!this.selectedPath && !this.popupPath) return;
				this.selectedPath = null;
				this.popupPath = null;
				this.paint();
				return;
			}
			this.selectedPath = null;
			this.popupPath = null;
			this.host.notifyMapCleared?.();
			this.paint();
		});
		stage.addEventListener('pointercancel', forget);
		const view = stage.ownerDocument.defaultView;
		const onWindowUp = (event: PointerEvent): void => {
			lift(event);
			const press = this.press;
			this.press = null;
			if (!press || pinched || event.button > 0) return;
			if (!mapPressIsClick(event.clientX - press.x, event.clientY - press.y, 8)) return;
			const hit = this.pinHitAt(event.clientX, event.clientY, event.target);
			if (!hit || !this.pinLayer || !this.pinTapZooms(hit.pin)) return;
			this.centerLat = hit.pin.lat;
			this.centerLon = hit.pin.lon;
			this.popupPath = null;
			this.popupPanned = false;
			this.pinTapStamp = Date.now();
			this.pinTapPath = hit.pin.path;
			this.pinTapKind = 'zoom';
			this.drag = null;
			const zed = Math.floor(this.zoom);
			this.setZoom(zoomToRevealPin(zed), true);
		};
		/** iOS can end a touch somewhere else, or only cancel it. */
		const onWindowCancel = (event: PointerEvent): void => { if (pointers.has(event.pointerId)) forget(); };
		const doc = stage.ownerDocument;
		const onHide = (): void => { if (doc.hidden) forget(); };
		view?.addEventListener('pointerup', onWindowUp, true);
		view?.addEventListener('pointercancel', onWindowCancel, true);
		const onOnline = (): void => { this.reloadFailedTiles(); };
		doc.addEventListener('visibilitychange', onHide);
		view?.addEventListener('online', onOnline);
		this.detachPress = () => {
			view?.removeEventListener('pointerup', onWindowUp, true);
			view?.removeEventListener('pointercancel', onWindowCancel, true);
			doc.removeEventListener('visibilitychange', onHide);
			view?.removeEventListener('online', onOnline);
		};
		stage.addEventListener('dblclick', (event) => {
			if (onControl(event)) return;
			event.preventDefault();
			this.setZoom(this.zoom + 1);
		});
		stage.addEventListener('keydown', (event) => {
			if (event.key === '+' || event.key === '=') {
				event.preventDefault();
				this.setZoom(this.zoom + 1);
			} else if (event.key === '-' || event.key === '_') {
				event.preventDefault();
				this.setZoom(this.zoom - 1);
			}
		});
		stage.addEventListener('wheel', (event) => {
			event.preventDefault();
			const pinch = event.ctrlKey || event.metaKey;
			const mouseWheel = !pinch && Math.abs(event.deltaY) >= 40 && Math.abs(event.deltaX) < 8;
			if (!pinch && !mouseWheel) {
				const scale = TILE * 2 ** this.zoom;
				this.centerLon -= (event.deltaX / scale) * 360;
				const y = latToTileY(this.centerLat, this.zoom) + event.deltaY / TILE;
				this.centerLat = tileYToLat(y, this.zoom);
				this.queuePaint();
				return;
			}
			if (pinch) this.setZoom(this.zoom - event.deltaY * 0.01, false);
			else this.setZoom(this.zoom + (event.deltaY < 0 ? 1 : -1), true);
		}, { passive: false });
	}

	private setZoom(zoom: number, whole = true): void {
		const next = whole ? Math.round(zoom) : zoom;
		this.zoom = Math.max(3, Math.min(18, next));
		// Whole steps are single taps and keys. A pinch sends many events a frame.
		if (whole) this.paint();
		else this.queuePaint();
	}

	/** For a drag, a pinch, and a scroll. The frame is painted once, however many events it had. */
	private queuePaint(): void {
		if (this.paintQueued) return;
		const view = this.stage?.ownerDocument.defaultView;
		if (!view?.requestAnimationFrame) {
			this.paint();
			return;
		}
		this.paintQueued = view.requestAnimationFrame(() => {
			this.paintQueued = 0;
			this.paint();
		});
	}

	private dropQueuedPaint(): void {
		if (!this.paintQueued) return;
		this.stage?.ownerDocument.defaultView?.cancelAnimationFrame?.(this.paintQueued);
		this.paintQueued = 0;
	}

	private paint(): void {
		this.dropQueuedPaint();
		const stage = this.stage;
		const pins = this.pinLayer;
		if (!stage || !pins) return;
		const box = stagePaintBox(stage.clientWidth, stage.clientHeight, this.laidOut);
		if (!box) return;
		this.laidOut = stage.clientWidth >= 2 && stage.clientHeight >= 2;
		const width = box.width;
		// A split map runs on behind the iPhone navigation. It centers on the part above that.
		const below = this.isFullscreen() ? 0 : Math.min(shellUnderPx(stage), Math.max(0, box.height - 2));
		const height = box.height - below;
		const z = Math.floor(this.zoom);
		const frac = 2 ** (this.zoom - z);
		const scale = 2 ** z;
		const cx = lonToTileX(this.centerLon, z);
		const cy = latToTileY(this.centerLat, z);
		const tilePx = TILE * frac;
		this.paintTiles(stage, pins, width, height, below, z, scale, cx, cy, tilePx);
		pins.empty();
		const cxF = cx * frac;
		const cyF = cy * frac;
		if (this.user) this.paintUser(pins, width, height, cxF, cyF);
		const projected = this.pins.map((pin) => ({ pin, point: this.project(pin.lat, pin.lon, width, height, cxF, cyF) }));
		const laid = layoutIdenticalPins(projected.map((item) => ({
			path: item.pin.path,
			x: item.point.x,
			y: item.point.y,
			lat: item.pin.lat,
			lon: item.pin.lon,
			urgency: item.pin.urgency,
			priority: item.pin.priority,
			snoozed: item.pin.snoozed === true,
			snoozeEndMs: item.pin.snoozeEndMs ?? null,
		})), Math.floor(this.zoom));
		const placed = projected.map((item) => {
			const point = laid.points.get(item.pin.path) ?? item.point;
			return { pin: item.pin, point };
		});
		this.lastPlaced = placed;
		this.paintStacks(pins, placed);
		for (const dot of laid.dots) this.paintFanDot(pins, dot);
		const popup = this.popupPath && Math.floor(this.zoom) > 12 && this.isFullscreen()
			? placed.find((item) => item.pin.path === this.popupPath)
			: null;
		if (popup) this.openCard(pins, popup.pin, popup.point);
		this.paintScale(width);
	}

	private paintScale(stageWidth: number): void {
		const bar = this.scaleBarEl;
		const label = this.scaleEl;
		if (!bar || !label) return;
		const metersPerPx = (156543.03392 * Math.cos((this.centerLat * Math.PI) / 180)) / 2 ** this.zoom;
		// On the iPhone the credit is on the same line, in 8px type. styles.css has the rest of that line.
		const line = this.stage?.ownerDocument.body.classList.contains('rv-phone-nav') === true;
		const target = line ? SCALE_LINE_PX : Math.min(96, Math.max(48, stageWidth * 0.18));
		const meters = niceMeters(metersPerPx * target);
		const px = Math.max(line ? 12 : 24, Math.round(meters / metersPerPx));
		bar.style.width = `${px}px`;
		label.textContent = meters >= 1000 ? `${meters / 1000} km` : `${meters} m`;
	}

	private paintUser(layer: HTMLElement, width: number, height: number, cx: number, cy: number): void {
		if (!this.user) return;
		const dot = layer.createDiv('rv-map-user');
		const point = this.project(this.user.lat, this.user.lon, width, height, cx, cy);
		dot.style.left = `${point.x}px`;
		dot.style.top = `${point.y}px`;
		armHoverTooltip(dot, 'Current location', { touch: true });
	}

	private paintTiles(
		stage: HTMLElement,
		pins: HTMLElement,
		width: number,
		height: number,
		below: number,
		z: number,
		scale: number,
		cx: number,
		cy: number,
		tilePx: number,
	): void {
		const epoch = this.host.tileCacheEpoch ?? 0;
		if (epoch !== this.tileEpoch) {
			this.tileEpoch = epoch;
			this.tileIndex = loadTileIndex();
		}
		const buffer = 2;
		const left = Math.floor(cx - width / 2 / tilePx) - buffer;
		const right = Math.floor(cx + width / 2 / tilePx) + buffer;
		const top = Math.floor(cy - height / 2 / tilePx) - buffer;
		const bottom = Math.floor(cy + (height / 2 + below) / tilePx) + buffer;
		const needed = new Set<string>();
		const visible = new Set<string>();
		const box = homeBoxFromPoints(this.pins);
		const viewLeft = Math.floor(cx - width / 2 / tilePx);
		const viewRight = Math.floor(cx + width / 2 / tilePx);
		const viewTop = Math.floor(cy - height / 2 / tilePx);
		const viewBottom = Math.floor(cy + (height / 2 + below) / tilePx);
		for (let x = left; x <= right; x += 1) {
			for (let y = top; y <= bottom; y += 1) {
				if (y < 0 || y >= scale) continue;
				const wrapped = ((x % scale) + scale) % scale;
				const key = tileKey(z, wrapped, y);
				needed.add(key);
				if (x >= viewLeft && x <= viewRight && y >= viewTop && y <= viewBottom) visible.add(key);
				let img = this.tileImgs.get(key);
				const back = this.paintTileBack(stage, pins, key, z, wrapped, y);
				if (!img) {
					img = stage.ownerDocument.createElement('img');
					img.className = 'rv-map-tile is-holding';
					img.alt = '';
					img.addEventListener('load', () => {
						if (!img || img.naturalWidth <= 0) return;
						this.tileRetries.delete(key);
						delete img.dataset.rvFailed;
						img.classList.add('is-ready');
						img.classList.remove('is-holding');
						this.tileSrc.set(key, img.currentSrc || img.src);
						this.tileIndex = noteViewedTile(this.tileIndex, {
							z,
							x: wrapped,
							y,
							home: tileIsHome(z, wrapped, y, box),
						}, Date.now());
						saveTileIndex(this.tileIndex);
						this.settleFrame();
					});
					const src = `https://tile.openstreetmap.org/${z}/${wrapped}/${y}.png`;
					img.addEventListener('error', () => { this.retryTile(key, src); });
					img.src = src;
					this.tileImgs.set(key, img);
					stage.insertBefore(img, pins);
				}
				const leftPx = `${(x - cx) * tilePx + width / 2}px`;
				const topPx = `${(y - cy) * tilePx + height / 2}px`;
				const sizePx = `${tilePx}px`;
				back.style.width = sizePx;
				back.style.height = sizePx;
				back.style.left = leftPx;
				back.style.top = topPx;
				img.style.width = sizePx;
				img.style.height = sizePx;
				img.style.left = leftPx;
				img.style.top = topPx;
				const holding = !tileReady(img);
				img.classList.toggle('is-holding', holding);
				if (holding && back.dataset.rvParent === '1') {
					img.style.backgroundImage = back.style.backgroundImage;
					img.style.backgroundPosition = back.style.backgroundPosition;
					img.style.backgroundSize = back.style.backgroundSize;
					img.style.backgroundRepeat = 'no-repeat';
				}
			}
		}
		const visibleReady = [...visible].every((key) => tileReady(this.tileImgs.get(key)));
		this.syncTileSettle(stage, pins, width, height, z, cx, cy, tilePx, visibleReady);
		stage.classList.toggle('is-map-unavailable', visible.size > 0 && ![...visible].some((key) => tileReady(this.tileImgs.get(key))) && [...visible].some((key) => this.tileImgs.get(key)?.dataset.rvFailed === '1'));
		if (!visibleReady) return;
		for (const [key, img] of this.tileImgs) {
			if (needed.has(key)) continue;
			this.dropTileRetry(key);
			img.remove();
			this.tileImgs.delete(key);
			const back = this.tileBacks.get(key);
			back?.remove();
			this.tileBacks.delete(key);
		}
	}

	/** A tile that failed is asked for again, a few times and further apart. After that it waits for the network. */
	private retryTile(key: string, src: string): void {
		const view = this.stage?.ownerDocument.defaultView;
		const img = this.tileImgs.get(key);
		if (!view || !img || this.tileTimers.has(key)) return;
		const tries = this.tileRetries.get(key) ?? 0;
		const wait = TILE_RETRY_MS[tries];
		if (wait == null) {
			img.dataset.rvFailed = '1';
			this.queuePaint();
			return;
		}
		this.tileRetries.set(key, tries + 1);
		this.tileTimers.set(key, view.setTimeout(() => {
			this.tileTimers.delete(key);
			if (this.tileImgs.get(key) === img && this.stage?.isConnected) img.src = src;
		}, wait));
	}

	private dropTileRetry(key: string): void {
		const timer = this.tileTimers.get(key);
		if (timer != null) window.clearTimeout(timer);
		this.tileTimers.delete(key);
		this.tileRetries.delete(key);
	}

	/** The network is back. Every tile that gave up starts over. */
	private reloadFailedTiles(): void {
		for (const [key, img] of this.tileImgs) {
			if (tileReady(img) || (this.tileRetries.get(key) ?? 0) === 0) continue;
			this.dropTileRetry(key);
			delete img.dataset.rvFailed;
			img.src = img.getAttribute('src') ?? '';
		}
		this.queuePaint();
	}

	/**
	 * Parent art sits under the tile. `is-holding` hides the image, not this
	 * layer, so a tile that has never loaded still covers the stage.
	 */
	private paintTileBack(stage: HTMLElement, pins: HTMLElement, key: string, z: number, x: number, y: number): HTMLElement {
		let back = this.tileBacks.get(key);
		if (!back?.isConnected) {
			back = stage.ownerDocument.createElement('div');
			back.className = 'rv-map-tile-back';
			stage.insertBefore(back, pins);
			this.tileBacks.set(key, back);
		}
		const parent = ancestorTileBackground(z, x, y, this.tileSrc) ?? unloadedAncestorTile(z, x, y);
		if (parent) {
			const image = `url("${parent.url}")`;
			back.dataset.rvParent = '1';
			back.style.backgroundImage = image;
			back.style.backgroundPosition = parent.position;
			back.style.backgroundSize = parent.size;
			back.style.backgroundRepeat = 'no-repeat';
		}
		return back;
	}

	/** Last complete frame stays under new tiles and slides with the pan until they load. */
	private syncTileSettle(
		stage: HTMLElement,
		pins: HTMLElement,
		width: number,
		height: number,
		z: number,
		cx: number,
		cy: number,
		tilePx: number,
		visibleReady: boolean,
	): void {
		if (!this.settleEl?.isConnected) {
			const hold = stage.ownerDocument.createElement('div');
			hold.className = 'rv-map-settle';
			stage.insertBefore(hold, pins);
			this.settleEl = hold;
		}
		const hold = this.settleEl;
		if (!hold) return;
		const dw = (width - this.settleW) / 2;
		const dh = (height - this.settleH) / 2;
		if (visibleReady) {
			const key = `${tilePx}|${[...this.tileImgs].filter(([, img]) => tileReady(img)).map(([name]) => name).join()}`;
			if (key === this.settleKey && this.settleZ === z) {
				hold.style.transform = `translate(${(this.settleCx - cx) * tilePx + dw}px, ${(this.settleCy - cy) * tilePx + dh}px)`;
				return;
			}
			this.settleKey = key;
			this.settleW = width;
			this.settleH = height;
			hold.replaceChildren();
			this.settleZ = z;
			this.settleCx = cx;
			this.settleCy = cy;
			this.settleTile = tilePx;
			for (const img of this.tileImgs.values()) {
				if (!tileReady(img)) continue;
				const clone = img.cloneNode(true);
				if (clone instanceof HTMLElement) {
					clone.classList.add('is-settle');
					hold.appendChild(clone);
				}
			}
			hold.style.transform = '';
			return;
		}
		if (this.settleZ < 0) {
			this.captureParentSettle(hold, z, cx, cy, tilePx);
			return;
		}
		if (this.settleZ === z) {
			const dx = (this.settleCx - cx) * tilePx + dw;
			const dy = (this.settleCy - cy) * tilePx + dh;
			hold.style.transform = `translate(${dx}px, ${dy}px)`;
			return;
		}
		const scale = tilePx / Math.max(1, this.settleTile);
		const dx = this.settleCx * this.settleTile - cx * tilePx;
		const dy = this.settleCy * this.settleTile - cy * tilePx;
		hold.style.transformOrigin = '0 0';
		hold.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
	}

	/** Parent tiles fill the settle layer before any image has loaded, including the first pan. */
	private captureParentSettle(hold: HTMLElement, z: number, cx: number, cy: number, tilePx: number): void {
		hold.replaceChildren();
		for (const back of this.tileBacks.values()) {
			if (back.dataset.rvParent !== '1') continue;
			const clone = back.cloneNode(true);
			if (!(clone instanceof HTMLElement)) continue;
			clone.classList.add('is-settle');
			hold.appendChild(clone);
		}
		if (hold.childElementCount === 0) return;
		this.settleKey = '';
		this.settleW = this.stage?.clientWidth ?? 0;
		this.settleH = this.stage ? this.stage.clientHeight - (this.isFullscreen() ? 0 : shellUnderPx(this.stage)) : 0;
		this.settleZ = z;
		this.settleCx = cx;
		this.settleCy = cy;
		this.settleTile = tilePx;
		hold.style.transform = '';
	}

	/** The pin button whose border box contains a viewport point. Used only when the element stack is unavailable. */
	private pinButtonAt(clientX: number, clientY: number): { pin: MapPin; point: { x: number; y: number }; button: HTMLElement } | null {
		const buttons = this.pinLayer?.querySelectorAll<HTMLElement>('button.rv-map-pin');
		if (!buttons) return null;
		let best: { pin: MapPin; point: { x: number; y: number }; button: HTMLElement } | null = null;
		let bestZ = -1;
		buttons.forEach((button) => {
			const rect = button.getBoundingClientRect();
			if (rect.width < 1 || rect.height < 1) return;
			if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
			const z = Number(button.style.zIndex) || 0;
			if (best && z < bestZ) return;
			const item = this.lastPlaced.find((entry) => entry.pin.path === (button.dataset.rvPath ?? ''));
			if (!item) return;
			best = { pin: item.pin, point: item.point, button };
			bestZ = z;
		});
		return best;
	}

	private pinFromTarget(target: Element | null): { pin: MapPin; point: { x: number; y: number }; button: HTMLElement } | null {
		const button = target?.closest('.rv-map-pin');
		if (!(button instanceof HTMLElement)) return null;
		const path = button.dataset.rvPath ?? '';
		const item = this.lastPlaced.find((entry) => entry.pin.path === path);
		if (!item) return null;
		return { pin: item.pin, point: item.point, button };
	}

	/**
	 * The pin element under the pointer. The event target wins, then the
	 * topmost pin in the element stack (a card may cover it). A nearby pin
	 * is never substituted.
	 */
	private pinHitAt(clientX: number, clientY: number, target: EventTarget | null): { pin: MapPin; point: { x: number; y: number }; button: HTMLElement } | null {
		const direct = target instanceof Element ? this.pinFromTarget(target) : null;
		if (direct) return direct;
		const view = this.stage?.ownerDocument.defaultView;
		const stack = view?.document?.elementsFromPoint?.(clientX, clientY) ?? [];
		for (const node of stack) {
			if (!(node instanceof Element)) continue;
			const hit = this.pinFromTarget(node);
			if (hit) return hit;
		}
		return this.pinButtonAt(clientX, clientY);
	}

	/** A count stack, or any pins drawn on top of each other, zooms instead of opening. */
	private pinTapZooms(pin: MapPin): boolean {
		const placed = this.lastPlaced;
		const spot = placed.find((entry) => entry.pin.path === pin.path)?.point;
		if (!spot) return false;
		const members = placed.map((item) => ({
			path: item.pin.path,
			x: item.point.x,
			y: item.point.y,
			urgency: item.pin.urgency,
			priority: item.pin.priority,
		}));
		const group = groupPinStacks(members).find((entry) => entry.some((member) => member.path === pin.path));
		return tapZoomsStack(Math.floor(this.zoom), group?.length ?? 0);
	}

	private paintFanDot(layer: HTMLElement, point: { x: number; y: number }): void {
		const dot = layer.createEl('span', { cls: 'rv-pin-fan-dot' });
		dot.style.left = `${point.x}px`;
		dot.style.top = `${point.y}px`;
	}

	private paintStacks(layer: HTMLElement, placed: { pin: MapPin; point: { x: number; y: number } }[]): void {
		const members = placed.map((item) => ({
			path: item.pin.path,
			x: item.point.x,
			y: item.point.y,
			urgency: item.pin.urgency,
			priority: item.pin.priority,
			snoozed: item.pin.snoozed === true,
			snoozeEndMs: item.pin.snoozeEndMs ?? null,
		}));
		const groups = groupPinStacks(members);
		for (const group of groups) {
			const drawn = pinsToDraw(group);
			drawn.drawn.forEach((member, index) => {
				const item = placed.find((entry) => entry.pin.path === member.path);
				if (!item) return;
				this.paintPin(layer, item.pin, item.point, placed, index === 0 ? drawn.label : null);
			});
		}
		pinBadgeRings(layer);
	}

	private paintPin(
		layer: HTMLElement,
		pin: MapPin,
		point: { x: number; y: number },
		placed: { pin: MapPin; point: { x: number; y: number } }[],
		count: string | null,
	): void {
		const selected = this.selectedPath === pin.path;
		const snoozed = pin.snoozed === true || pin.stateIcon === 'moon';
		const ghost = pin.stateIcon != null && !snoozed;
		const button = layer.createEl('button', {
			cls: `rv-map-pin is-drop${ghost ? ' is-fresh' : ''}${snoozed ? ' is-snoozed' : ''}${selected ? ' is-selected' : ''}`,
			attr: { type: 'button', 'aria-label': pin.name },
		});
		button.style.setProperty('--pin-color', pin.color);
		button.style.setProperty('--rv-urgency-accent', pin.color);
		paintUrgencyInk(button, pin.color);
		button.createSpan('rv-pin-tipshadow');
		const shape = button.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
		shape.setAttribute('class', 'rv-pin-shape');
		shape.setAttribute('viewBox', '0 0 42 54');
		const outline = button.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
		outline.setAttribute('d', dropPath());
		shape.appendChild(outline);
		button.appendChild(shape);
		const head = button.createSpan('rv-pin-head');
		if (pin.stateIcon) {
			button.dataset.pinState = pin.stateIcon;
			setIcon(head, pin.stateIcon);
			sizePinGlyph(head, 25);
		} else {
			mountUrgencyGlyph(head, pin.glyph);
			sizePinGlyph(head, MAP_PIN_GLYPH_PX);
		}
		if (count) {
			const dot = button.createSpan({ cls: 'rv-pin-stack-count', text: count });
			const painted = resolvePaintedColor(button, pin.color || 'var(--interactive-accent)');
			const band = parseCssColor(painted);
			if (band) dot.style.color = autoInk(band);
		}
		button.dataset.rvPath = pin.path;
		button.style.left = `${point.x}px`;
		button.style.top = `${point.y}px`;
		button.style.zIndex = String(pinUrgencyZ(pin.urgency, selected, snoozed, pin.snoozeEndMs ?? null));
		if (this.flashPath === pin.path && Date.now() < this.flashUntil) button.addClass('rv-pin-flash');
		button.addEventListener('pointerdown', (event) => {
			if (event.button > 0) return;
			button.dataset.rvX = String(event.clientX);
			button.dataset.rvY = String(event.clientY);
		});
		const onTap = (event: PointerEvent | MouseEvent): void => {
			if (event.button > 0) return;
			if (event.type !== 'click') {
				const downX = Number(button.dataset.rvX ?? event.clientX);
				const downY = Number(button.dataset.rvY ?? event.clientY);
				if (Math.hypot(event.clientX - downX, event.clientY - downY) > 8) return;
			}
			event.preventDefault();
			event.stopPropagation();
			const path = button.dataset.rvPath ?? pin.path;
			const live = this.lastPlaced.find((entry) => entry.pin.path === path);
			this.activatePin(live?.pin ?? pin, live?.point ?? point, this.lastPlaced, layer, button);
		};
		button.addEventListener('pointerup', onTap);
		button.addEventListener('click', onTap);
	}

	/** Mouse button 0 and touch (`button === -1`) both count. A second event for the same tap does not zoom twice. */
	private activatePin(
		pin: MapPin,
		point: { x: number; y: number },
		placed: { pin: MapPin; point: { x: number; y: number } }[],
		layer: HTMLElement,
		button: HTMLElement,
	): void {
		const path = button.dataset.rvPath || pin.path;
		const live = this.lastPlaced.find((entry) => entry.pin.path === path);
		const chosen = live?.pin ?? pin;
		const spot = live?.point ?? point;
		const now = Date.now();
		if (now - this.pinTapStamp < 400 && (this.pinTapKind === 'zoom' || this.pinTapPath === chosen.path)) return;
		this.pinTapStamp = now;
		this.pinTapPath = chosen.path;
		const zed = Math.floor(this.zoom);
		if (this.pinTapZooms(chosen)) {
			this.pinTapKind = 'zoom';
			this.centerLat = chosen.lat;
			this.centerLon = chosen.lon;
			this.popupPath = null;
			this.popupPanned = false;
			this.setZoom(zoomToRevealPin(zed), true);
			return;
		}
		if (!this.isFullscreen() && (this.fullscreenScope === 'hub' || this.fullscreenScope === 'split')) {
			this.pinTapKind = 'open';
			this.selectedPath = chosen.path;
			this.popupPath = null;
			const path = button.dataset.rvPath || chosen.path;
			if (this.fullscreenScope === 'hub') this.host.openMapNote(path);
			else this.host.openSplitNote?.(path);
			button.addClass('is-selected');
			return;
		}
		this.pinTapKind = 'open';
		this.selectedPath = chosen.path;
		if (this.isFullscreen()) {
			this.popupPath = chosen.path;
			this.popupPanned = false;
			this.openCard(layer, chosen, spot);
			button.addClass('is-selected');
			return;
		}
		this.popupPath = null;
		this.host.notifyPin?.(chosen.path);
		button.addClass('is-selected');
	}

	/** Intersection of the stage and the window, in stage-local coordinates. */
	private visibleFrame(): { left: number; top: number; width: number; height: number } {
		const stage = this.stage;
		const view = stage?.ownerDocument.defaultView;
		if (!stage) return { left: 0, top: 0, width: 390, height: 640 };
		const frame = stage.getBoundingClientRect();
		const viewW = view?.innerWidth ?? frame.width;
		const viewH = view?.innerHeight ?? frame.height;
		const doc = stage.ownerDocument;
		const chrome = doc ? contentBottom(viewH, measureBottomChrome(doc), readSafeAreaBottom(doc)) : viewH;
		const viewBottom = Math.min(viewH, chrome) - POPUP_MARGIN_PX;
		const left = Math.max(0, -frame.left);
		const top = Math.max(0, -frame.top);
		const right = Math.min(frame.width, Math.max(left, viewW - frame.left));
		const bottom = Math.min(frame.height, Math.max(top, viewBottom - frame.top));
		return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
	}

	private panPixels(dx: number, dy: number): void {
		const scale = TILE * 2 ** this.zoom;
		this.centerLon += (dx / scale) * 360;
		const y = latToTileY(this.centerLat, this.zoom) - dy / TILE;
		this.centerLat = tileYToLat(y, this.zoom);
		this.paint();
	}

	private openCard(layer: HTMLElement, pin: MapPin, point: { x: number; y: number }): void {
		layer.querySelectorAll('.rv-map-card').forEach((node) => node.remove());
		const shell = layer.createDiv('rv-map-card rv-locator-glancable');
		const frame = this.visibleFrame();
		const stageBox = {
			width: this.stage?.clientWidth || frame.width,
			height: this.stage?.clientHeight || frame.height,
		};
		const cardWidth = this.popupCardWidth();
		const cardHeight = Math.min(320, Math.max(120, frame.height - 16));
		shell.style.width = `${cardWidth}px`;
		shell.style.minWidth = `${cardWidth}px`;
		shell.style.maxWidth = `${cardWidth}px`;
		shell.style.maxHeight = `${cardHeight}px`;
		const origin = popupClearOfChrome({ x: point.x, y: point.y - 8 }, {
			width: cardWidth,
			height: cardHeight,
		}, stageBox, frame);
		shell.style.left = `${Math.round(origin.left)}px`;
		shell.style.top = `${Math.round(origin.top)}px`;
		shell.style.zIndex = String(pinUrgencyZ(pin.urgency, true) + 1);
		shell.addEventListener('click', (event) => {
			// The pin's own tap ends in a click where the card has just appeared. It is not a tap on the card.
			const stray = event.detail > 0 && !this.cardPressed;
			const control = event.target instanceof Element && event.target.closest(FULL_CARD_CONTROL) != null;
			if (!stray && control) return;
			event.preventDefault();
			event.stopPropagation();
			// In the list, a blank tap or the address finds the pin. Here that is done, so the card opens its visit.
			if (!stray) this.host.openMapNote(pin.path);
		}, true);
		shell.addEventListener('click', (event) => {
			event.stopPropagation();
		});
		this.host.rememberLiveFix?.(this.user);
		const painted = this.host.paintGlanceCard?.(shell, pin.path) === true;
		if (!painted) this.paintFallbackCard(shell, pin);
		pinBadgeRings(shell);
		const card = shell.querySelector('.rv-locator-card');
		const placeShell = (): void => {
			snapAbsoluteOrigin(shell);
			if (card instanceof HTMLElement) snapFlowBox(card, true);
		};
		placeShell();
		const nudge = (): void => {
			const stage = this.stage;
			if (!stage || !shell.isConnected) return;
			const rect = shell.getBoundingClientRect();
			if (rect.width < 1 || rect.height < 1) return;
			const nextFrame = this.visibleFrame();
			const nextStage = {
				width: stage.clientWidth || nextFrame.width,
				height: stage.clientHeight || nextFrame.height,
			};
			const limit = Math.max(80, nextFrame.height - 8);
			if (rect.height > limit) shell.style.maxHeight = `${limit}px`;
			const fitted = popupClearOfChrome({ x: point.x, y: point.y - 8 }, {
				width: rect.width,
				height: Math.min(rect.height, limit),
			}, nextStage, nextFrame);
			shell.style.left = `${Math.round(fitted.left)}px`;
			shell.style.top = `${Math.round(fitted.top)}px`;
			placeShell();
		};
		// Now, from the real height. Waiting a frame showed every repaint of the card in the wrong place first.
		nudge();
		if (typeof requestAnimationFrame === 'function') requestAnimationFrame(nudge);
	}

	/**
	 * The same card width as the list: full leaf minus the real scrollbar,
	 * through the Glancable grid rule. A side map does not narrow it.
	 */
	private popupCardWidth(): number {
		const settings = this.host.settings;
		const note = this.contentEl?.classList.contains('rv-note-map') === true;
		const leaf = this.host.popupLeafPx?.(note) ?? this.host.glanceLayoutWidth?.() ?? 0;
		const gutter = this.host.popupScrollbarPx?.(note) ?? 0;
		const windowW = this.stage?.ownerDocument.defaultView?.innerWidth ?? 0;
		const width = leaf > 1 ? leaf : windowW;
		return glancableCardWidthPx(width, leaf > 1 ? gutter : 0, settings, settings.glancableFitCount);
	}

	/** Used only when the Glancable view is not mounted to paint the same card. */
	private paintFallbackCard(shell: HTMLElement, pin: MapPin): void {
		const marks = urgencyMark(pin.urgency, pin.priority);
		const card = shell.createDiv('rv-locator-card has-actions');
		card.style.setProperty('--rv-urgency-accent', pin.color);
		paintUrgencyInk(card, pin.color);
		card.style.setProperty('--rv-badge-count', '3');
		card.style.setProperty('--rv-font-scale', '1');
		const openNote = (): void => { this.host.openMapNote(pin.path); };
		const name = card.createDiv('rv-locator-card-name');
		const link = name.createEl('a', {
			cls: 'rv-locator-file-link',
			text: pin.name,
			href: pin.path,
			attr: { 'aria-label': pin.name },
		});
		link.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			openNote();
		});
		const place = card.createDiv('rv-locator-place');
		const earth = place.createSpan('rv-locator-place-earth');
		setIcon(earth, 'earth');
		if (pin.card.address) {
			place.createSpan({ cls: 'rv-locator-card-street', text: pin.card.address });
		}
		if (pin.card.city) {
			place.createSpan({ cls: 'rv-locator-city-lg', text: pin.card.city });
		}
		const lines = this.host.settings.glancableLines;
		const lineOn = (id: keyof typeof lines): boolean => lines[id] !== false;
		const study = pin.card.study;
		const compact = this.host.settings.compactMode !== false;
		const showSpoke = lineOn('last-spoke') && (!study || this.host.settings.studyShowSpoke);
		const showAttempted = lineOn('last-attempted') && (!study || this.host.settings.studyShowAttempted);
		const showMet = lineOn('met');
		if (study || showSpoke || showAttempted || showMet) {
			const when = card.createDiv(compact ? 'rv-locator-when is-compact' : 'rv-locator-when');
			if (study) this.cardSlot(when, 'book-marked', pin.card.studied || '—', !pin.card.studied);
			if (showSpoke) this.cardSlot(when, 'message-circle', pin.card.spoke || '—', !pin.card.spoke);
			if (showAttempted) this.cardSlot(when, 'clock', pin.card.attempted || '—', !pin.card.attempted);
			if (showMet) this.cardSlot(when, 'home', pin.card.met || '—', !pin.card.met);
		}
		const foot = card.createDiv('rv-locator-card-foot');
		const ratio = pin.card.study ? pin.card.studyRatio : pin.card.visits;
		const snoozedPin = pin.snoozed === true || pin.stateIcon === 'moon';
		paintGlanceFoot(foot, {
			showPerson: true,
			metWith: pin.card.metWith,
			ratio,
			ratioTitle: ratio,
			daypart: cardReturnLead(new Date(), this.host.settings.cardReturnFormat),
			bucket: '',
			showReturn: this.host.settings.showCardReturnStatus !== false,
			snoozed: snoozedPin,
			snoozeLabel: '',
			snoozeDays: '',
		});
		const actions = card.createSpan('rv-locator-card-actions');
		const urgency = snoozedPin
			? appendBadge(actions, { kind: 'icon', icon: 'moon', band: marks.band, label: 'Urgency' })
			: appendBadge(actions, { kind: 'urgency', glyphs: marks.glyphs, band: marks.band, label: 'Urgency' });
		urgency.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			this.host.promptUrgencyMenu?.(pin.path, pin.name, event);
		});
		appendBadge(actions, { kind: 'priority', rank: String(pin.priority), label: `Priority ${pin.priority}` });
		const route = appendBadge(actions, { kind: 'icon', icon: 'route', label: 'Directions' });
		route.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			void this.host.openRoute(pin.path);
		});
	}

	private cardSlot(parent: HTMLElement, icon: string, text: string, empty: boolean): void {
		const slot = parent.createSpan({ cls: `rv-locator-slot${empty ? ' is-empty' : ''}` });
		const mark = slot.createSpan('rv-locator-slot-icon');
		setIcon(mark, icon);
		slot.createSpan({ cls: 'rv-locator-slot-text', text });
	}

	private fitAll(): void {
		const points = [
			...this.pins.map((pin) => ({ lat: pin.lat, lon: pin.lon })),
			...(this.user ? [this.user] : []),
		];
		if (points.length === 0) return;
		const lats = points.map((point) => point.lat);
		const lons = points.map((point) => point.lon);
		this.centerLat = average(lats);
		this.centerLon = average(lons);
		const span = Math.max(spread(lats), spread(lons));
		this.zoom = span < 0.02 ? 15 : span < 0.08 ? 13 : span < 0.3 ? 11 : span < 1 ? 9 : 6;
		this.paint();
	}

	/** A tap centers on the held position at once, then on a new one when it lands. */
	private locateMe(): void {
		const held = this.user;
		if (held) this.centerOnUser(held);
		const geo = typeof navigator === 'undefined' ? undefined : navigator.geolocation;
		if (!geo || this.host.settings.distanceTest) return;
		void requestLocationFix(geo, undefined, true).then((fix) => {
			if (!fix || !this.stage?.isConnected) return;
			if (held && held.lat === fix.lat && held.lon === fix.lon) return;
			this.host.rememberLiveFix?.(fix);
			this.centerOnUser(fix);
		});
	}

	private centerOnUser(fix: { lat: number; lon: number }): void {
		this.user = fix;
		this.userCentered = true;
		this.centerLat = fix.lat;
		this.centerLon = fix.lon;
		this.zoom = 15;
		this.paint();
	}

	private project(
		lat: number,
		lon: number,
		width: number,
		height: number,
		cx: number,
		cy: number,
	): { x: number; y: number } {
		return {
			x: (lonToTileX(lon, this.zoom) - cx) * TILE + width / 2,
			y: (latToTileY(lat, this.zoom) - cy) * TILE + height / 2,
		};
	}
}

/**
 * Map pin diameter. 15% over the original 42px pin, before the 50% enlargement.
 * Popup badges use the Glancable card's control size. Hub badges stay 28px.
 */
export const MAP_PIN_PX = 48;

/** 0.70 × the 42px teardrop head. */
export const MAP_PIN_GLYPH_PX = 29.4;

/** 15% over the original 46px cluster. */
export const MAP_CLUSTER_PX = 53;

/** Force pin icons past `svg { width: 1em }`, which followed the 22px pin font-size. */
export function sizePinGlyph(host: HTMLElement, px = MAP_PIN_GLYPH_PX): void {
	host.querySelectorAll('svg').forEach((node) => {
		if (!(node instanceof SVGElement)) return;
		node.style.setProperty('width', `${px}px`, 'important');
		node.style.setProperty('height', `${px}px`, 'important');
		node.style.setProperty('min-width', `${px}px`, 'important');
		node.style.setProperty('min-height', `${px}px`, 'important');
	});
}

export function tileReady(img: HTMLImageElement | undefined): boolean {
	return img?.classList.contains('is-ready') === true && img.naturalWidth > 0;
}

/**
 * A stage that already painted at its real size must not throw that frame away
 * while the next box is still 0. The first paint, including a test with no
 * layout box, still uses a stand-in size so a zoom change can redraw.
 */
export function stagePaintBox(clientWidth: number, clientHeight: number, paintedAtRealSize: boolean): { width: number; height: number } | null {
	if (clientWidth >= 2 && clientHeight >= 2) return { width: clientWidth, height: clientHeight };
	if (paintedAtRealSize) return null;
	return { width: 640, height: 480 };
}

/** A loaded coarser tile covers a new tile until its own image arrives. */
export function ancestorTileBackground(
	z: number,
	x: number,
	y: number,
	srcs: ReadonlyMap<string, string>,
): { url: string; position: string; size: string } | null {
	for (let level = 1; level <= z; level += 1) {
		const div = 2 ** level;
		const url = srcs.get(tileKey(z - level, Math.floor(x / div), Math.floor(y / div)));
		if (!url) continue;
		const cellX = x % div;
		const cellY = y % div;
		const denom = Math.max(1, div - 1);
		return {
			url,
			position: `${(cellX / denom) * 100}% ${(cellY / denom) * 100}%`,
			size: `${div * 100}% ${div * 100}%`,
		};
	}
	return null;
}

/** Coarser OSM tile for a cell whose parents were never cached. Empty maps stay null in {@link ancestorTileBackground}. */
export function unloadedAncestorTile(
	z: number,
	x: number,
	y: number,
): { url: string; position: string; size: string } | null {
	if (z <= 0) return null;
	const div = 2;
	const parentX = Math.floor(x / div);
	const parentY = Math.floor(y / div);
	return {
		url: `https://tile.openstreetmap.org/${z - 1}/${parentX}/${parentY}.png`,
		position: `${(x % div) * 100}% ${(y % div) * 100}%`,
		size: `${div * 100}% ${div * 100}%`,
	};
}

function bestRank(pins: readonly MapPin[]): number {
	let best = Number.POSITIVE_INFINITY;
	for (const pin of pins) {
		if (pin.rank < best) best = pin.rank;
	}
	return best;
}

function rafOrNow(fn: () => void): number {
	if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(() => { fn(); });
	fn();
	return 0;
}

function average(values: number[]): number {
	if (values.length === 0) return 0;
	return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function spread(values: number[]): number {
	if (values.length === 0) return 0;
	return Math.max(...values) - Math.min(...values);
}

/** Phone hub stack. Obsidian mobile has no workspace splits. */
export function mountEmbeddedMap(
	parent: HTMLElement,
	host: MapHost,
	scope: 'hub' | 'split' = 'hub',
): {
	destroy(): void;
	refresh(): void;
	focus(path: string | null, center: boolean, source?: 'follow' | 'card'): void;
	applyRenderedOrder(paths: readonly string[]): void;
	invalidateSize(): void;
} {
	const map = Object.create(RvMapView.prototype) as RvMapView;
	map.contentEl = parent;
	map.bindHost(host, scope);
	void map.onOpen();
	return {
		destroy: () => { void map.onClose(); },
		refresh: () => { map.recenter(); },
		focus: (path, center, source) => { map.focusPath(path, center, source); },
		applyRenderedOrder: (paths: readonly string[]) => { map.applyRenderedOrder(paths); },
		invalidateSize: () => { map.invalidateSize(); },
	};
}

function pointerSpan(pointers: ReadonlyMap<number, { x: number; y: number }>): number {
	const points = [...pointers.values()];
	const a = points[0];
	const b = points[1];
	if (!a || !b) return 0;
	return Math.hypot(a.x - b.x, a.y - b.y);
}

function niceMeters(meters: number): number {
	const steps = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
	let best = steps[0] ?? 5;
	for (const step of steps) {
		if (step <= meters) best = step;
	}
	return best;
}

function tileYToLat(y: number, zoom: number): number {
	const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
	return (180 / Math.PI) * Math.atan(Math.sinh(n));
}
