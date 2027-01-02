import { ItemView, setIcon, type WorkspaceLeaf } from 'obsidian';
import { armHoverTooltip, armIconTooltip } from './title-fit';
import { glancableCardWidthPx } from './glancable-density';
import { GEOAPIFY_ATTRIBUTION, OSM_ATTRIBUTION } from './constants';
import { paintGlanceFoot } from './glance-foot';
import { appendBadge, mountUrgencyGlyph, pinBadgeRings, snapAbsoluteOrigin, snapFlowBox } from './glancable-view';
import { cardReturnLead } from './schedule';
import { contentBottom, measureBottomChrome, POPUP_MARGIN_PX, readSafeAreaBottom } from './chrome-inset';
import { dropPath, groupPinStacks, latToTileY, layoutIdenticalPins, lonToTileX, mapPressIsClick, pinsToDraw, pinUrgencyZ, popupClearOfChrome, rankPinsFromRenderedList, STACK_GROUP_PX, tapZoomsStack, zoomToRevealPin, type MapPin } from './map-pins';
import { urgencyMark } from './scoring';
import { homeBoxFromPoints, loadTileIndex, noteViewedTile, saveTileIndex, tileIsHome, tileKey, type TileRecord } from './tile-index';
import { autoInk, paintUrgencyInk, parseCssColor, resolvePaintedColor } from './color-math';
import { hostIsHidden } from './hub-surface';
import { fitDrawn, type FitRoom } from './map-fit';
import { shellUnderPx } from './map-shell';
import { LivePosition } from './live-position';
import { HeadingSources, arrowAngle, compassOf, easeHeading } from './heading';
import { requestLocationFix, watchCourse } from './location-fix';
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
	/** This pointerup only closed the dock. It is not a tap on the map. */
	tookTap?(event: Event): boolean;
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
/** Two fingers that move this far around each other mean to turn the map. Less is a pinch. */
const TURN_LOCK_PX = 25;
/** Let go this close to north, and the map settles on north. */
const NORTH_SNAP_DEG = 7;
const NORTH_MS = 250;
const KEY_TURN_DEG = 15;
/** How often a still arrow looks whether its compass or GPS went quiet. */
const HEADING_CHECK_MS = 1000;
/** A level is placed from a tile near its middle, so its numbers stay small. Past this it starts over. */
const LEVEL_REACH = 200;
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
	/** Over every pin and under the map buttons. Holds the one card of a full screen map. */
	private cardLayer: HTMLElement | null = null;
	private position: LivePosition | null = null;
	/** The first fix centers the map. A later one only moves the dot. */
	private userCentered = false;
	private drag: { x: number; y: number; moved: boolean } | null = null;
	/** Degrees clockwise from north of what is at the top of the screen. Never saved. */
	private bearing = 0;
	private turnFrame = 0;
	private turnGoal: number | null = null;
	private needle: SVGSVGElement | null = null;
	/** This press moved, turned, or zoomed the map. Letting go over a pin is not a tap on the pin. */
	private moved = false;
	/** Pins under a finger. iOS stops telling about a touch whose element is gone, so they stay until it ends. */
	private heldPins = new Set<HTMLElement>();
	/** The visible part of the stage at the last paint. */
	private viewW = 0;
	private viewH = 0;
	private paintedBox = '';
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
	private tileBacks = new Map<string, { el: HTMLElement; seen: number }>();
	private tileSrc = new Map<string, string>();
	/** Every tile sits in here, so a pan, a turn, a pinch, and a new size each move one thing. */
	private ground: HTMLElement | null = null;
	private levels = new Map<number, TileLevel>();
	private viewedTiles: { z: number; x: number; y: number; home: boolean }[] = [];
	private viewedTimer = 0;
	/** Pins that are on the map, kept from one paint to the next. */
	private pinEls = new Map<string, { el: HTMLElement; look: string }>();
	private userDot: HTMLElement | null = null;
	private headings = new HeadingSources();
	/** What the arrow shows, still on its way to the last reading. Null shows the dot alone. */
	private heading: number | null = null;
	private headingFrame = 0;
	private headingTimer = 0;
	private dropHeadings: (() => void) | null = null;
	private fanDots: HTMLElement[] = [];
	private cardShown: { path: string; width: number; shell: HTMLElement; place(point: { x: number; y: number }): void } | null = null;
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
		this.cardLayer = null;
		this.position?.stop();
		this.position = null;
		this.userCentered = false;
		this.drag = null;
		this.bearing = 0;
		this.turnFrame = 0;
		this.turnGoal = null;
		this.needle = null;
		this.moved = false;
		this.heldPins = new Set();
		this.viewW = 0;
		this.viewH = 0;
		this.paintedBox = '';
		this.ground = null;
		this.levels = new Map();
		this.viewedTiles = [];
		this.viewedTimer = 0;
		this.pinEls = new Map();
		this.userDot = null;
		this.headings = new HeadingSources();
		this.heading = null;
		this.headingFrame = 0;
		this.headingTimer = 0;
		this.dropHeadings = null;
		this.fanDots = [];
		this.cardShown = null;
		this.press = null;
		this.detachPress?.();
		this.detachPress = null;
		this.releaseTouches = null;
		this.paintQueued = 0;
		this.layoutQueued = false;
		this.tileRetries = new Map();
		this.tileTimers = new Map();
		this.settleQueued = false;
		this.laidOut = false;
		this.selectedPath = null;
		this.detachMap = null;
		this.stageObserver = null;
		this.tileImgs = new Map();
		this.tileBacks = new Map();
		this.tileSrc = new Map();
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
		const compass = bar.createEl('button', {
			cls: 'rv-map-compass',
			attr: { type: 'button', 'aria-label': 'Point north' },
		});
		armIconTooltip(compass, 'Point north');
		this.needle = drawNeedle(compass);
		compass.addEventListener('click', () => this.turnTo(0, NORTH_MS));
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
		this.ground = this.stage.createDiv('rv-map-ground');
		this.pinLayer = this.stage.createDiv('rv-map-pins');
		this.cardLayer = this.stage.createDiv('rv-map-cards');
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
		this.watchHeading();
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
		this.stopTurn();
		this.dropHeadings?.();
		this.dropHeadings = null;
		this.saveViewedTiles();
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

	/**
	 * The map has a new size. It is drawn for that size in the same frame, so a
	 * dragged edge and the map move together. A map with no size yet waits for its layout.
	 */
	invalidateSize(): void {
		const stage = this.stage;
		if (!stage || stage.clientWidth < 2 || stage.clientHeight < 2) {
			this.repaintAfterLayout();
			return;
		}
		if (this.paintedBox !== this.boxNow(stage)) this.paint();
	}

	private boxNow(stage: HTMLElement): string {
		return `${stage.clientWidth}|${stage.clientHeight}|${this.isFullscreen() ? 0 : shellUnderPx(stage)}`;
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
		// This runs after layout and before the screen is drawn. A size that is already painted costs nothing.
		this.stageObserver = new ResizeObserver(() => { this.invalidateSize(); });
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
		this.forgetPainted();
		this.paint();
	}

	/** The next paint draws every pin and the card again, for a new color, theme, or note. */
	private forgetPainted(): void {
		this.pinEls?.forEach((kept) => { kept.look = ''; });
		this.cardShown = null;
	}

	/** Called when an already-open map is asked to center again. */
	recenter(): void {
		this.forgetPainted();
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

	/** Opening a map never prompts. The compass joins in if it was allowed before, or once a tap on My location allows it. */
	private watchHeading(): void {
		const view = this.stage?.ownerDocument.defaultView;
		if (!view || this.host.settings.distanceTest) return;
		const turn = (): void => { this.queueHeading(view); };
		const stops = [
			compassOf(view).listen((value) => {
				this.headings.hearCompass(value, Date.now());
				turn();
			}),
			watchCourse((course) => {
				this.headings.hearCourse(course, Date.now());
				turn();
			}),
		];
		this.dropHeadings = () => {
			for (const stop of stops) stop();
			view.cancelAnimationFrame?.(this.headingFrame);
			view.clearTimeout(this.headingTimer);
			this.headingFrame = 0;
			this.headingTimer = 0;
		};
	}

	/** Frames run only while the arrow still has a way to go. */
	private queueHeading(view: Window): void {
		if (this.headingFrame || typeof view.requestAnimationFrame !== 'function') return;
		let last = 0;
		const step = (now: number): void => {
			this.headingFrame = 0;
			const heard = this.headings.read(Date.now());
			const goal = heard?.value ?? null;
			if (goal === null || this.heading === null) this.heading = goal;
			else this.heading = easeHeading(this.heading, goal, last ? Math.min(100, now - last) : 16, heard?.source);
			last = now;
			this.paintHeading();
			if (goal !== null && this.heading !== goal) this.headingFrame = view.requestAnimationFrame(step);
			else this.awaitStaleHeading(view);
		};
		this.headingFrame = view.requestAnimationFrame(step);
	}

	/** A source that goes quiet says nothing, so the arrow looks again by itself until it is gone. */
	private awaitStaleHeading(view: Window): void {
		view.clearTimeout(this.headingTimer);
		this.headingTimer = this.heading === null ? 0 : view.setTimeout(() => { this.queueHeading(view); }, HEADING_CHECK_MS);
	}

	/** Only the arrow turns. The dot stays on the place, and the map's own turn is taken off. */
	private paintHeading(): void {
		const dot = this.userDot;
		if (!dot) return;
		const arrow = dot.querySelector<SVGSVGElement>(':scope > .rv-map-heading');
		if (this.heading === null) {
			arrow?.remove();
			return;
		}
		const shown = arrow ?? drawHeading(dot);
		const turn = `rotate(${arrowAngle(this.heading, this.bearing).toFixed(1)}deg)`;
		if (shown.style.transform !== turn) shown.style.transform = turn;
	}

	private applyUserFix(fix: { lat: number; lon: number }): void {
		this.user = fix;
		this.host.rememberLiveFix?.(this.user);
		if (!this.host.mapFocusPath && !this.userCentered) {
			this.centerLat = this.user.lat;
			this.centerLon = this.user.lon;
		}
		this.userCentered = true;
		// Its card tells the distance from here.
		this.cardShown = null;
		this.paint();
	}

	private bindStage(): void {
		const stage = this.stage;
		if (!stage) return;
		stage.tabIndex = 0;
		const pointers = new Map<number, { x: number; y: number }>();
		let pinch: Pinch | null = null;
		/** A mouse turn. The ground under the pointer goes around with it. */
		let turn: { x: number; y: number; left: number; top: number; spun: number; bearing: number; moved: boolean } | null = null;
		/** Two fingers were down since the last first finger. The lift that ends it is not a tap. */
		let pinched = false;
		const forget = (): void => {
			pointers.clear();
			this.drag = null;
			this.press = null;
			const turned = pinch?.turned === true || turn?.moved === true;
			pinch = null;
			turn = null;
			pinched = false;
			this.moved = false;
			this.dropHeldPins();
			stage.removeClass('is-grabbing');
			if (turned) this.settleNorth();
		};
		this.releaseTouches = forget;
		/** One finger is up. A pinch that keeps a finger goes on as a pan from there. */
		const lift = (event: PointerEvent): void => {
			if (!pointers.delete(event.pointerId) || pointers.size >= 2) return;
			const turned = pinch?.turned === true;
			pinch = null;
			const left = [...pointers.values()][0];
			if (left && pinched) this.drag = { x: left.x, y: left.y, moved: true };
			if (turned) this.settleNorth();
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
			if (!onControl(event)) this.stopTurn();
			this.press = { x: event.clientX, y: event.clientY };
			const pin = event.target instanceof Element ? event.target.closest<HTMLElement>('.rv-map-pin') : null;
			if (pin && event.pointerType === 'touch') {
				// One finger on a pin is a tap. With another finger it is part of a pinch.
				this.heldPins.add(pin);
			} else if (onControl(event)) return;
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			if (pointers.size >= 2) {
				this.drag = null;
				pinched = true;
				this.moved = true;
				pinch = this.startPinch(stage, pointers);
				return;
			}
			if (pin) return;
			if (event.shiftKey) {
				const box = stage.getBoundingClientRect();
				turn = { x: event.clientX, y: event.clientY, left: box.left, top: box.top, spun: 0, bearing: this.bearing, moved: false };
				return;
			}
			this.drag = { x: event.clientX, y: event.clientY, moved: false };
		});
		stage.addEventListener('pointermove', (event) => {
			if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			if (pinch && pointers.size >= 2) {
				this.movePinch(pinch, pointers);
				return;
			}
			if (turn) {
				if (!turn.moved && mapPressIsClick(event.clientX - turn.x, event.clientY - turn.y, 4)) return;
				turn.moved = true;
				this.moved = true;
				stage.addClass('is-grabbing');
				const midX = turn.left + this.viewW / 2;
				const midY = turn.top + this.viewH / 2;
				// Right at the middle a small move is a large angle.
				if (Math.hypot(event.clientX - midX, event.clientY - midY) > 16) {
					turn.spun += turnBetween(Math.atan2(turn.y - midY, turn.x - midX), Math.atan2(event.clientY - midY, event.clientX - midX));
				}
				turn.x = event.clientX;
				turn.y = event.clientY;
				this.bearing = wrapBearing(turn.bearing - turn.spun);
				this.queuePaint();
				return;
			}
			if (!this.drag) return;
			const dx = event.clientX - this.drag.x;
			const dy = event.clientY - this.drag.y;
			if (!this.drag.moved) {
				if (mapPressIsClick(dx, dy, 8)) return;
				this.drag.moved = true;
				this.moved = true;
				stage.addClass('is-grabbing');
			}
			// From the last place, not from the first. The map may still be turning to north under it.
			this.drag.x = event.clientX;
			this.drag.y = event.clientY;
			this.panBy(dx, dy);
			this.queuePaint();
		});
		stage.addEventListener('pointerup', (event) => {
			lift(event);
			if (pointers.size > 0) return;
			if (this.host.tookTap?.(event)) {
				forget();
				return;
			}
			if (pinched || turn?.moved) {
				forget();
				return;
			}
			turn = null;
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
			if (!press || pinched || turn?.moved || event.button > 0 || this.host.tookTap?.(event)) return;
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
			} else if (event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
				event.preventDefault();
				this.turnTo((this.turnGoal ?? this.bearing) + (event.key === 'ArrowRight' ? KEY_TURN_DEG : -KEY_TURN_DEG), 120);
			}
		});
		stage.addEventListener('wheel', (event) => {
			event.preventDefault();
			const closer = event.ctrlKey || event.metaKey;
			const mouseWheel = !closer && Math.abs(event.deltaY) >= 40 && Math.abs(event.deltaX) < 8;
			if (!closer && !mouseWheel) {
				this.panBy(event.deltaX, -event.deltaY);
				this.queuePaint();
				return;
			}
			if (closer) {
				const box = stage.getBoundingClientRect();
				const x = event.clientX - box.left;
				const y = event.clientY - box.top;
				const held = this.groundAt(x, y);
				this.setZoom(this.zoom - event.deltaY * 0.01, false);
				this.holdGround(held, x, y);
			}
			else this.setZoom(this.zoom + (event.deltaY < 0 ? 1 : -1), true);
		}, { passive: false });
	}

	/** Both fingers, from where they are now. */
	private startPinch(stage: HTMLElement, pointers: ReadonlyMap<number, { x: number; y: number }>): Pinch | null {
		const pair = fingerPair(pointers);
		if (!pair) return null;
		const box = stage.getBoundingClientRect();
		return {
			left: box.left,
			top: box.top,
			zoom: this.zoom,
			span: pair.span,
			angle: pair.angle,
			spun: 0,
			turned: false,
			from: 0,
			bearing: this.bearing,
			ground: this.groundAt(pair.x - box.left, pair.y - box.top),
		};
	}

	/** Closer, around, and along with the fingers. The ground between them stays between them. */
	private movePinch(pinch: Pinch, pointers: ReadonlyMap<number, { x: number; y: number }>): void {
		const pair = fingerPair(pointers);
		if (!pair || pinch.span <= 0) return;
		pinch.spun += turnBetween(pinch.angle, pair.angle);
		pinch.angle = pair.angle;
		if (!pinch.turned && Math.abs(pinch.spun) * (Math.PI / 180) * (pair.span / 2) > TURN_LOCK_PX) {
			pinch.turned = true;
			// From here, so the map does not jump to catch up.
			pinch.from = pinch.spun;
		}
		if (pinch.turned) this.bearing = wrapBearing(pinch.bearing - (pinch.spun - pinch.from));
		if (pair.span > 0) this.zoom = clampZoom(pinch.zoom + Math.log2(pair.span / pinch.span));
		this.holdGround(pinch.ground, pair.x - pinch.left, pair.y - pinch.top);
		this.queuePaint();
	}

	/** The place under a point of the stage, on a world one tile wide. */
	private groundAt(x: number, y: number): { x: number; y: number } {
		const size = TILE * 2 ** this.zoom;
		const off = spin(x - this.viewW / 2, y - this.viewH / 2, this.bearing);
		return { x: lonToTileX(this.centerLon, 0) + off.x / size, y: latToTileY(this.centerLat, 0) + off.y / size };
	}

	/** Move the map until that place is under this point of the stage. */
	private holdGround(ground: { x: number; y: number }, x: number, y: number): void {
		const now = this.groundAt(x, y);
		this.centerLon = tileXToLon(lonToTileX(this.centerLon, 0) + ground.x - now.x);
		this.centerLat = tileYToLat(Math.min(1, Math.max(0, latToTileY(this.centerLat, 0) + ground.y - now.y)), 0);
	}

	/** Move the map by this much of the screen, whichever way it is turned. */
	private panBy(dx: number, dy: number): void {
		const held = this.groundAt(0, 0);
		this.holdGround(held, dx, dy);
	}

	/** The short way around. At that bearing already, nothing happens. */
	private turnTo(bearing: number, ms: number): void {
		this.stopTurn();
		const goal = wrapBearing(bearing);
		const from = this.bearing;
		const delta = wrapBearing(goal - from);
		if (delta === 0) return;
		const view = this.stage?.ownerDocument.defaultView;
		const still = view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
		if (still || !view?.requestAnimationFrame) {
			this.bearing = goal;
			this.paint();
			return;
		}
		this.turnGoal = goal;
		let start = 0;
		const step = (now: number): void => {
			start ||= now;
			const part = Math.min(1, (now - start) / ms);
			this.turnFrame = 0;
			this.bearing = part < 1 ? wrapBearing(from + delta * (1 - (1 - part) ** 3)) : goal;
			if (part < 1) this.turnFrame = view.requestAnimationFrame(step);
			else this.turnGoal = null;
			this.paint();
		};
		this.turnFrame = view.requestAnimationFrame(step);
	}

	private stopTurn(): void {
		if (this.turnFrame) this.stage?.ownerDocument.defaultView?.cancelAnimationFrame?.(this.turnFrame);
		this.turnFrame = 0;
		this.turnGoal = null;
	}

	private settleNorth(): void {
		if (Math.abs(this.bearing) < NORTH_SNAP_DEG) this.turnTo(0, 160);
	}

	private setZoom(zoom: number, whole = true): void {
		const next = whole ? Math.round(zoom) : zoom;
		this.zoom = clampZoom(next);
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
		this.viewW = width;
		this.viewH = height;
		this.paintedBox = this.boxNow(stage);
		if (this.needle) this.needle.style.transform = `translate(-50%, -50%) rotate(${-this.bearing}deg)`;
		this.paintTiles(stage, width, height, below);
		const size = TILE * 2 ** this.zoom;
		const cx = lonToTileX(this.centerLon, 0) * size;
		const cy = latToTileY(this.centerLat, 0) * size;
		this.paintUser(pins, width, height, cx, cy);
		const projected = this.pins.map((pin) => ({ pin, point: this.project(pin.lat, pin.lon, width, height, cx, cy) }));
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
		this.paintFanDots(pins, laid.dots);
		const popup = this.popupPath && Math.floor(this.zoom) > 12 && this.isFullscreen()
			? placed.find((item) => item.pin.path === this.popupPath)
			: null;
		if (popup) this.openCard(popup.pin, popup.point);
		else {
			this.cardLayer?.empty();
			this.cardShown = null;
		}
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
		if (!this.user) {
			this.userDot?.remove();
			this.userDot = null;
			return;
		}
		if (!this.userDot?.isConnected) {
			this.userDot = layer.createDiv('rv-map-user');
			layer.insertBefore(this.userDot, layer.firstChild);
			armHoverTooltip(this.userDot, 'Current location', { touch: true });
		}
		placeAt(this.userDot, this.project(this.user.lat, this.user.lon, width, height, cx, cy));
		this.paintHeading();
	}

	private paintTiles(stage: HTMLElement, width: number, height: number, below: number): void {
		const epoch = this.host.tileCacheEpoch ?? 0;
		if (epoch !== this.tileEpoch) {
			this.tileEpoch = epoch;
			this.viewedTiles = [];
			this.tileIndex = loadTileIndex();
		}
		const z = Math.floor(this.zoom);
		const scale = 2 ** z;
		const tilePx = TILE * 2 ** (this.zoom - z);
		const cx = lonToTileX(this.centerLon, z);
		const cy = latToTileY(this.centerLat, z);
		const level = this.levelAt(z, cx, cy);
		if (!level) return;
		this.placeLevels(width, height);
		const buffer = 2;
		// The tiles under the four corners of the screen, whichever way the map is turned.
		const corners = [[-width / 2, -height / 2], [width / 2, -height / 2], [-width / 2, height / 2 + below], [width / 2, height / 2 + below]]
			.map(([x, y]) => spin(x ?? 0, y ?? 0, this.bearing));
		const viewLeft = Math.floor(cx + Math.min(...corners.map((at) => at.x)) / tilePx);
		const viewRight = Math.floor(cx + Math.max(...corners.map((at) => at.x)) / tilePx);
		const viewTop = Math.floor(cy + Math.min(...corners.map((at) => at.y)) / tilePx);
		const viewBottom = Math.floor(cy + Math.max(...corners.map((at) => at.y)) / tilePx);
		/** A turned screen leaves empty corners in its box of tiles. Those are not asked for. */
		const reaches = (x: number, y: number, spare: number): boolean => {
			if (this.bearing === 0) return x >= viewLeft - spare && x <= viewRight + spare && y >= viewTop - spare && y <= viewBottom + spare;
			const at = spin((x + 0.5 - cx) * tilePx, (y + 0.5 - cy) * tilePx, -this.bearing);
			const room = tilePx * (Math.SQRT1_2 + spare);
			return Math.abs(at.x) <= width / 2 + room && at.y >= -height / 2 - room && at.y <= height / 2 + below + room;
		};
		const needed = new Set<string>();
		const visible = new Set<string>();
		let box: ReturnType<typeof homeBoxFromPoints> | undefined;
		for (let x = viewLeft - buffer; x <= viewRight + buffer; x += 1) {
			for (let y = viewTop - buffer; y <= viewBottom + buffer; y += 1) {
				if (y < 0 || y >= scale || !reaches(x, y, buffer)) continue;
				const wrapped = ((x % scale) + scale) % scale;
				const key = tileKey(z, wrapped, y);
				needed.add(key);
				if (reaches(x, y, 0)) visible.add(key);
				let img = this.tileImgs.get(key);
				if (!img) {
					img = stage.ownerDocument.createElement('img');
					img.className = 'rv-map-tile is-holding';
					img.alt = '';
					const home = tileIsHome(z, wrapped, y, box ??= homeBoxFromPoints(this.pins));
					img.addEventListener('load', () => {
						if (!img || img.naturalWidth <= 0) return;
						this.tileRetries.delete(key);
						delete img.dataset.rvFailed;
						img.classList.add('is-ready');
						img.classList.remove('is-holding');
						this.tileSrc.set(key, img.currentSrc || img.src);
						this.dropTileBack(key);
						this.noteViewed({ z, x: wrapped, y, home });
						this.queuePaint();
					});
					const src = `https://tile.openstreetmap.org/${z}/${wrapped}/${y}.png`;
					img.addEventListener('error', () => { this.retryTile(key, src); });
					img.src = src;
					this.tileImgs.set(key, img);
					level.el.appendChild(img);
				}
				const at = { x: (x - level.x) * TILE, y: (y - level.y) * TILE };
				placeAt(img, at);
				if (!tileReady(img)) placeAt(this.paintTileBack(level.el, key, z, wrapped, y), at);
			}
		}
		const visibleReady = [...visible].every((key) => tileReady(this.tileImgs.get(key)));
		stage.classList.toggle('is-map-unavailable', visible.size > 0 && ![...visible].some((key) => tileReady(this.tileImgs.get(key))) && [...visible].some((key) => this.tileImgs.get(key)?.dataset.rvFailed === '1'));
		// Until then the last zoom stays under the new tiles.
		if (!visibleReady) return;
		for (const [key, img] of this.tileImgs) {
			if (needed.has(key)) continue;
			this.dropTileRetry(key);
			img.remove();
			this.tileImgs.delete(key);
			this.dropTileBack(key);
		}
		for (const [at, old] of this.levels) {
			if (at === z) continue;
			old.el.remove();
			this.levels.delete(at);
		}
	}

	/** The tiles of one whole zoom. The one in use is over the others. */
	private levelAt(z: number, cx: number, cy: number): TileLevel | null {
		const ground = this.ground;
		if (!ground) return null;
		const sitting = this.levels.get(z);
		if (sitting && Math.abs(sitting.x - cx) < LEVEL_REACH && Math.abs(sitting.y - cy) < LEVEL_REACH) {
			if (ground.lastElementChild !== sitting.el) ground.appendChild(sitting.el);
			return sitting;
		}
		if (sitting) {
			for (const [key, img] of this.tileImgs) {
				if (img.parentElement !== sitting.el) continue;
				this.dropTileRetry(key);
				this.tileImgs.delete(key);
				this.dropTileBack(key);
			}
			sitting.el.remove();
		}
		const el = ground.ownerDocument.createElement('div');
		el.className = 'rv-map-level';
		ground.appendChild(el);
		const made = { el, x: Math.floor(cx), y: Math.floor(cy) };
		this.levels.set(z, made);
		return made;
	}

	/** Turn, size, and place every level around the middle of the visible map. */
	private placeLevels(width: number, height: number): void {
		const ground = this.ground;
		if (!ground) return;
		const turned = `translate(${width / 2}px, ${height / 2}px) rotate(${-this.bearing}deg)`;
		if (ground.style.transform !== turned) ground.style.transform = turned;
		for (const [z, level] of this.levels) {
			const x = (level.x - lonToTileX(this.centerLon, z)) * TILE;
			const y = (level.y - latToTileY(this.centerLat, z)) * TILE;
			level.el.style.transform = `scale(${2 ** (this.zoom - z)}) translate(${x}px, ${y}px)`;
		}
	}

	/** Viewed tiles are written down together. One write for each tile stopped a drag for a moment. */
	private noteViewed(tile: { z: number; x: number; y: number; home: boolean }): void {
		this.viewedTiles.push(tile);
		const view = this.stage?.ownerDocument.defaultView;
		if (!view) {
			this.saveViewedTiles();
			return;
		}
		if (!this.viewedTimer) this.viewedTimer = view.setTimeout(() => { this.saveViewedTiles(); }, 600);
	}

	private saveViewedTiles(): void {
		if (this.viewedTimer) this.stage?.ownerDocument.defaultView?.clearTimeout(this.viewedTimer);
		this.viewedTimer = 0;
		if (this.viewedTiles.length === 0) return;
		for (const tile of this.viewedTiles) this.tileIndex = noteViewedTile(this.tileIndex, tile, Date.now());
		this.viewedTiles = [];
		saveTileIndex(this.tileIndex);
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
	private paintTileBack(level: HTMLElement, key: string, z: number, x: number, y: number): HTMLElement {
		const kept = this.tileBacks.get(key);
		// A nearer parent can only come from a tile that has loaded since.
		if (kept?.el.isConnected && kept.seen === this.tileSrc.size) return kept.el;
		const back = kept?.el.isConnected ? kept.el : level.ownerDocument.createElement('div');
		if (!back.isConnected) {
			back.className = 'rv-map-tile-back';
			level.insertBefore(back, level.firstChild);
		}
		this.tileBacks.set(key, { el: back, seen: this.tileSrc.size });
		const parent = ancestorTileBackground(z, x, y, this.tileSrc) ?? unloadedAncestorTile(z, x, y);
		if (parent) {
			back.dataset.rvParent = '1';
			back.style.backgroundImage = `url("${parent.url}")`;
			back.style.backgroundPosition = parent.position;
			back.style.backgroundSize = parent.size;
		}
		return back;
	}

	private dropTileBack(key: string): void {
		this.tileBacks.get(key)?.el.remove();
		this.tileBacks.delete(key);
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
	 * topmost pin in the element stack. A card hides the pins under it from
	 * every tap. A nearby pin is never substituted.
	 */
	private pinHitAt(clientX: number, clientY: number, target: EventTarget | null): { pin: MapPin; point: { x: number; y: number }; button: HTMLElement } | null {
		const direct = target instanceof Element ? this.pinFromTarget(target) : null;
		if (direct) return direct;
		if (target instanceof Element && target.closest('.rv-map-card')) return null;
		const view = this.stage?.ownerDocument.defaultView;
		const stack = view?.document?.elementsFromPoint?.(clientX, clientY) ?? [];
		for (const node of stack) {
			if (!(node instanceof Element)) continue;
			if (node.closest('.rv-map-card')) return null;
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

	private paintFanDots(layer: HTMLElement, points: readonly { x: number; y: number }[]): void {
		while (this.fanDots.length > points.length) this.fanDots.pop()?.remove();
		points.forEach((point, index) => {
			const dot = this.fanDots[index] ??= layer.createEl('span', { cls: 'rv-pin-fan-dot' });
			placeAt(dot, point);
		});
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
		const order: HTMLElement[] = [];
		const gone = new Map(this.pinEls);
		let fresh = false;
		for (const group of groups) {
			const drawn = pinsToDraw(group);
			drawn.drawn.forEach((member, index) => {
				const item = placed.find((entry) => entry.pin.path === member.path);
				if (!item) return;
				const count = index === 0 ? drawn.label : null;
				const look = JSON.stringify([item.pin.color, item.pin.name, item.pin.glyph, item.pin.stateIcon, item.pin.snoozed === true, count]);
				const kept = this.pinEls.get(item.pin.path);
				let el = kept?.el;
				if (!el || kept?.look !== look) {
					if (el) this.takePin(el);
					el = this.paintPin(layer, item.pin, item.point, count);
					this.pinEls.set(item.pin.path, { el, look });
					fresh = true;
				}
				gone.delete(item.pin.path);
				order.push(el);
				this.placePin(el, item.pin, item.point);
			});
		}
		for (const [path, kept] of gone) {
			this.takePin(kept.el);
			this.pinEls.delete(path);
		}
		// Pins of one urgency cover each other in this order.
		let next = this.userDot?.parentElement === layer ? this.userDot.nextElementSibling : layer.firstElementChild;
		for (const el of order) {
			if (el === next) next = el.nextElementSibling;
			else layer.insertBefore(el, next);
		}
		if (fresh) pinBadgeRings(layer);
	}

	private takePin(el: HTMLElement): void {
		if (this.heldPins.has(el)) el.style.visibility = 'hidden';
		else el.remove();
	}

	private dropHeldPins(): void {
		for (const el of this.heldPins) if (el.style.visibility === 'hidden') el.remove();
		this.heldPins.clear();
	}

	/** What can change on a pin that stays. */
	private placePin(button: HTMLElement, pin: MapPin, point: { x: number; y: number }): void {
		const selected = this.selectedPath === pin.path;
		const snoozed = pin.snoozed === true || pin.stateIcon === 'moon';
		placeAt(button, point);
		button.classList.toggle('is-selected', selected);
		button.classList.toggle('rv-pin-flash', this.flashPath === pin.path && Date.now() < this.flashUntil);
		const z = String(pinUrgencyZ(pin.urgency, selected, snoozed, pin.snoozeEndMs ?? null));
		if (button.style.zIndex !== z) button.style.zIndex = z;
	}

	private paintPin(
		layer: HTMLElement,
		pin: MapPin,
		point: { x: number; y: number },
		count: string | null,
	): HTMLElement {
		const snoozed = pin.snoozed === true || pin.stateIcon === 'moon';
		const ghost = pin.stateIcon != null && !snoozed;
		const button = layer.createEl('button', {
			cls: `rv-map-pin is-drop${ghost ? ' is-fresh' : ''}${snoozed ? ' is-snoozed' : ''}`,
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
		button.addEventListener('pointerdown', (event) => {
			if (event.button > 0) return;
			button.dataset.rvX = String(event.clientX);
			button.dataset.rvY = String(event.clientY);
		});
		const onTap = (event: PointerEvent | MouseEvent): void => {
			if (event.button > 0) return;
			if (this.moved && (event.type !== 'click' || event.detail > 0)) return;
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
		return button;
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
			this.openCard(chosen, spot);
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

	private openCard(pin: MapPin, point: { x: number; y: number }): void {
		const layer = this.cardLayer;
		if (!layer) return;
		const width = this.popupCardWidth();
		const shown = this.cardShown;
		if (shown?.path === pin.path && shown.width === width && shown.shell.isConnected) {
			shown.place(point);
			return;
		}
		layer.empty();
		const shell = layer.createDiv('rv-map-card rv-locator-glancable');
		const frame = this.visibleFrame();
		const stageBox = {
			width: this.stage?.clientWidth || frame.width,
			height: this.stage?.clientHeight || frame.height,
		};
		const cardWidth = width;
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
		let spot = point;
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
			const fitted = popupClearOfChrome({ x: spot.x, y: spot.y - 8 }, {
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
		this.cardShown = {
			path: pin.path,
			width,
			shell,
			place: (next) => {
				spot = next;
				nudge();
			},
		};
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

	/** Every pin, as close as they fit. The map keeps its direction. With no pins it goes to where the user is. */
	private fitAll(): void {
		this.stopTurn();
		const points = this.pins.map((pin) => ({
			path: pin.path,
			urgency: pin.urgency,
			priority: pin.priority,
			snoozed: pin.snoozed === true,
			snoozeEndMs: pin.snoozeEndMs ?? null,
			...spin(lonToTileX(pin.lon, 0) * TILE, latToTileY(pin.lat, 0) * TILE, -this.bearing),
		}));
		const fit = fitDrawn(points, this.fitRoom(), (zoom) => groupPinStacks(points, STACK_GROUP_PX / 2 ** zoom).flatMap((group) => pinsToDraw(group).drawn));
		if (!fit) {
			if (this.user) this.centerOnUser(this.user);
			return;
		}
		const center = spin(fit.x, fit.y, this.bearing);
		this.centerLon = tileXToLon(center.x / TILE);
		this.centerLat = tileYToLat(center.y / TILE, 0);
		this.zoom = fit.zoom;
		// A card would cover some of them.
		this.popupPath = null;
		this.paint();
	}

	/** What of the map can be seen, and what floats over it. */
	private fitRoom(): FitRoom {
		const room: FitRoom = { width: this.viewW || 640, height: this.viewH || 480, top: 0, right: 0, bottom: 0, left: 0, stack: null };
		const stage = this.stage;
		const box = stage?.getBoundingClientRect();
		const view = stage?.ownerDocument.defaultView;
		if (!stage || !box || !view || box.width < 2) return room;
		const style = view.getComputedStyle(stage.ownerDocument.body);
		const safe = (edge: string): number => Number.parseFloat(style.getPropertyValue(`--safe-area-inset-${edge}`)) || 0;
		room.top = Math.max(0, safe('top') - box.top);
		room.left = Math.max(0, safe('left') - box.left);
		room.right = Math.max(0, box.right - (view.innerWidth - safe('right')));
		room.bottom = Math.max(0, box.top + room.height - (view.innerHeight - safe('bottom')));
		for (const el of Array.from(stage.ownerDocument.querySelectorAll('.rv-nav-selector, .rv-bar-shell'))) {
			// A full screen map on the iPhone has no capsule.
			if (el.closest('.rv-nav.is-away') && this.isFullscreen()) continue;
			const bar = el.getBoundingClientRect();
			if (bar.width < 2 || bar.height < 2 || bar.right <= box.left || bar.left >= box.right) continue;
			if ((bar.top + bar.bottom) / 2 < box.top + room.height / 2) room.top = Math.max(room.top, bar.bottom - box.top);
			// Open strips come and go. The capsule is always there.
			else if (!el.matches('.is-sort-open, .is-search-open')) room.bottom = Math.max(room.bottom, box.top + room.height - bar.top);
		}
		const buttons = (stage.closest('.rv-map') ?? stage.parentElement)?.querySelector('.rv-map-bar')?.getBoundingClientRect();
		if (buttons && buttons.width > 1) room.stack = { left: buttons.left - box.left, top: buttons.top - box.top, right: buttons.right - box.left, bottom: buttons.bottom - box.top };
		return room;
	}

	/** A tap centers on the held position at once, then on a new one when it lands. */
	private locateMe(): void {
		const view = this.stage?.ownerDocument.defaultView;
		// First, while this is still the tap itself. iOS asks for the compass only inside one.
		if (view && !this.host.settings.distanceTest) compassOf(view).ask();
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
		const at = spin(lonToTileX(lon, this.zoom) * TILE - cx, latToTileY(lat, this.zoom) * TILE - cy, -this.bearing);
		return { x: at.x + width / 2, y: at.y + height / 2 };
	}
}

interface TileLevel {
	el: HTMLElement;
	/** The tile at its 0, 0. */
	x: number;
	y: number;
}

interface Pinch {
	left: number;
	top: number;
	zoom: number;
	span: number;
	/** Of the line between the fingers, at the last move. */
	angle: number;
	/** Degrees clockwise since the second finger came down. */
	spun: number;
	turned: boolean;
	from: number;
	bearing: number;
	/** What was between the fingers when they came down. */
	ground: { x: number; y: number };
}

/** Turn a step on the screen into one on a map with this bearing. The other way with the bearing negated. */
export function spin(x: number, y: number, bearing: number): { x: number; y: number } {
	if (bearing === 0) return { x, y };
	const angle = (bearing * Math.PI) / 180;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** -180 to 180. North is exactly 0. */
export function wrapBearing(degrees: number): number {
	const turned = ((degrees % 360) + 540) % 360 - 180;
	return turned === 0 ? 0 : turned;
}

/** Degrees clockwise from one angle in radians to another, the short way. */
function turnBetween(from: number, to: number): number {
	return wrapBearing(((to - from) * 180) / Math.PI);
}

function clampZoom(zoom: number): number {
	return Math.max(3, Math.min(18, zoom));
}

/** An element at a point of its layer. Written only when it moved. */
function placeAt(el: HTMLElement, point: { x: number; y: number }): void {
	const left = `${point.x}px`;
	const top = `${point.y}px`;
	if (el.style.left !== left) el.style.left = left;
	if (el.style.top !== top) el.style.top = top;
}

/** A thin needle: a closed point for north, an open one for south. */
function drawNeedle(button: HTMLElement): SVGSVGElement {
	const ns = 'http://www.w3.org/2000/svg';
	const svg = button.ownerDocument.createElementNS(ns, 'svg');
	const look = { class: 'svg-icon', viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
	for (const [name, value] of Object.entries(look)) svg.setAttribute(name, value);
	for (const d of ['M12 2 16.7 13 H7.3 Z', 'M8.6 17 12 21.6 15.4 17']) {
		const path = button.ownerDocument.createElementNS(ns, 'path');
		path.setAttribute('d', d);
		svg.appendChild(path);
	}
	button.appendChild(svg);
	return svg;
}

/** From the middle of the dot: under its ring, whole to here, and gone at the tip. 68 degrees wide. */
const BEAM = { from: 10.8, whole: 14.7, tip: 32, half: 34 } as const;
/** How much of it is left on the way from `whole` to `tip`. */
const BEAM_FADE: readonly (readonly [at: number, left: number])[] = [[BEAM.whole, 1], [17, 0.84], [20, 0.65], [23, 0.45], [26, 0.28], [29, 0.12], [BEAM.tip, 0]];
let beams = 0;

/** The beam outside the dot, pointing north. Its box is centered on the dot, so it turns around the place itself. */
function drawHeading(dot: HTMLElement): SVGSVGElement {
	const ns = 'http://www.w3.org/2000/svg';
	const add = (parent: Element, tag: string, look: Record<string, string>): Element => {
		const part = dot.ownerDocument.createElementNS(ns, tag);
		for (const [name, value] of Object.entries(look)) part.setAttribute(name, value);
		return parent.appendChild(part);
	};
	const svg = dot.ownerDocument.createElementNS(ns, 'svg');
	svg.setAttribute('class', 'rv-map-heading');
	svg.setAttribute('viewBox', '-32 -32 64 64');
	svg.setAttribute('aria-hidden', 'true');
	beams += 1;
	const fade = (name: string, most: number): string => {
		const id = `rv-beam-${name}-${beams}`;
		const shade = add(svg, 'radialGradient', { id, gradientUnits: 'userSpaceOnUse', cx: '0', cy: '0', r: String(BEAM.tip), class: `rv-beam-${name}` });
		for (const [at, left] of BEAM_FADE) add(shade, 'stop', { offset: String(at / BEAM.tip), 'stop-opacity': (most * left).toFixed(3) });
		return `url(#${id})`;
	};
	const spot = (r: number, side: number): string => {
		const turn = BEAM.half * side * Math.PI / 180;
		return `${(Math.sin(turn) * r).toFixed(2)} ${(-Math.cos(turn) * r).toFixed(2)}`;
	};
	const { from, tip } = BEAM;
	add(svg, 'path', { d: `M${spot(from, -1)} L${spot(tip, -1)} A${tip} ${tip} 0 0 1 ${spot(tip, 1)} L${spot(from, 1)} A${from} ${from} 0 0 0 ${spot(from, -1)} Z`, fill: fade('light', 0.85) });
	add(svg, 'path', { d: `M${spot(from, -1)} L${spot(tip, -1)} M${spot(from, 1)} L${spot(tip, 1)}`, stroke: fade('edge', 0.75), 'stroke-width': '0.76', fill: 'none' });
	dot.appendChild(svg);
	return svg;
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

/** The middle of two fingers, how far apart they are, and the angle from one to the other. */
function fingerPair(pointers: ReadonlyMap<number, { x: number; y: number }>): { x: number; y: number; span: number; angle: number } | null {
	const [a, b] = pointers.values();
	if (!a || !b) return null;
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x) };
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

function tileXToLon(x: number): number {
	return (x - Math.floor(x)) * 360 - 180;
}
