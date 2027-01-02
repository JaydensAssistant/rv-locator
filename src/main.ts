import type { EditorView } from '@codemirror/view';
import { MarkdownView, Modal, Notice, Platform, Plugin, TFile, WorkspaceLeaf, getFrontMatterInfo, parseYaml, setIcon, type App, type HoverParent, type IconName, type OpenViewState, type QueryController, type ViewState } from 'obsidian';
import { nextPresetSort, presetOf, sortArrow, sortPresetChipLabel, SORT_PRESETS, type NearbyScope } from './active-layout';
import { addressesMatchOneForOne, bindAddressDirections, buildAutocompleteUrl, buildCountySuggestUrl, countyPlaceCacheKey, directionsUrl, normalizeAddress, openExternalUrl, parseGeocodeBody, readCountyPlaceId, recentAddresses, refreshBodyMapLink, type GeocodeBias } from './address';
import { ADDRESS_SUGGEST_HOME_RADIUS_M, type SuggestFetchResult } from './address-suggest';
import { collapseAttemptLog, decorateAttemptLog, DIGEST_POLISH_VERSION, upsertAttemptDigest } from './attempt-digest';
import { getCached, rememberResults, sanitizeCache } from './cache';
import {
	GLANCABLE_VIEW_TYPE,
	HOVER_SOURCE,
	REQUEST_GAP_MS,
} from './constants';
import { GeocodeRequestError, geocodeAddress } from './geocode-client';
import { applyGeocodeHit, assignProperty, ensureQuotedLocationList, fillCity, fillSuccessfulVisits, isLockedAddressName, locationPair, planGeocodeWork, readAddress, readProperty, removeProperty, type GeocodeWorkItem, type NoteSnapshot } from './frontmatter';
import { countyNameKey, decideGeocodePick, homeCountyHits, mergeHomeFirst, placeFilterParam, preferHomeRegion } from './home-base';
import { OLD_FIELD_LEFT, highestNotesKey, notesKeyIn } from './note-marks';
import { NoteTextIndex } from './note-text';
import { HUB_STACK_BELOW_PX, applyNoteMapFrame, leafHoldsHub, mapPanePx, viewportHeightPx, writeViewportHeight } from './hub-layout';
import { appendCompanionTaken, companionRecency, formatStoredCompanion, recentCompanionNames as collectRecentCompanionNames, stabilizeCompanionFrontmatter as quoteCompanionFrontmatter } from './companions';
import { appendLogLine, appendShareToFirstStamp, applyVisitBody, applyVisitFrontmatter, ensureAttemptLog, ensureDashboardLeadBlank, ensureVisitButtons, ensureVisitNotesHeading, formatFrontmatterDateTime, formatVisitStamp, insertHomeHeading, nextVisitNotesProperty, recordLoggedLessons, refreshHomeStampAges, restoreExactVisitClocks, shouldNudgePriority, unfoldDashboard, type VisitOutcome } from './visit-log';
import { applyVisitChangeFrontmatter, describeVisit, editVisit, hintFor, insertVisit, listVisits, removeVisit, resolveVisit, visitFacts, type VisitChange, type VisitEntry, type VisitFacts, type VisitHint } from './visit-editor';
import { ConfirmActionModal, LiteraturePromptModal, VisitEditModal, VisitPickModal } from './visit-modals';
import { LESSONS, MEDIA_TITLES, PUBLICATION_TITLES, emptyShare, formatStudyFraction, rememberCustom, renameCustom, renameLabelInMarkdown, shareFromNewRvDraft, shareTitles, studyPrefill, type VisitShare } from './catalog';
import type { ShareFieldOptions } from './catalog-fields';
import { newestLessonProgress, visitExtraMarkup } from './visit-share';
import { RvBaseIndex } from './rv-bases';
import { renderNativeVisitButtons } from './native-buttons';
import { nativeRvNote, nativeRvTitle, RETURN_VISITS_BASE_BODY } from './native-note';
import { decorateArchiveButton, decorateMapLink, decorateVisitControls, ensureIconAlias, readVisitNamesFrom, VisitButtonLongPress, type VisitTarget } from './visit-controls';
import { applyLiveUrgency, decorateNoteChrome, jumpToDayInRoot, revealAttemptLogWhenReady, type NoteChromeHost } from './note-chrome';
import { dismissOpenMenus, keepMenuOnScreen, type BarSurface } from './app-bar';
import { barTabId, createBarShell, dispatchBarTab, paintBarEarth, paintBarLead, paintSurfaceAccent, pinBarToScreen, pinBarUnderHeader, type BarTabHost } from './bar-shell';
import { clearNoteHubBar, closeNoteFind, mountNoteHubBar, openNoteFind } from './note-hub-bar';
import { campaignIsActive, isCovered, localDay, sanitizeCampaign, withCovered, withoutCovered, type CampaignRecord } from './campaign';
import { askCampaignCovered, CampaignModal } from './campaign-modal';
import { hubGroupsFromCache } from './hub-cache';
import { clearGlanceHold } from './glance-hold';
import { concealHubList, hostIsHidden, isHubSwapFile, noteSurfaceShown, tabElement, tabSwapsFiles, type HubLeaver } from './hub-surface';
import { HubKeeper, type KeeperLeaf, type ViewMakers } from './hub-keeper';
import { NoteArrival, drawRest, rendererIsDone } from './note-arrival';
import { mountNewRvCover, waitForDashboard } from './new-rv-cover';
import { compassOf } from './heading';
import { activeLeafElement, HubOpenerList } from './hub-openers';
import { shownHubStage } from './map-handoff';
import { copyShellBand, mapFloorRatio, createMapShell, destroyMapShell, ensureMapSpacer, holdShellSize, markShellSide, mapRoomPx, matchShellToSlot, noteNeedsMapSlot, pickNoteMapHost, placeShellOver, removeMapSpacers, shellBandPx, showMapShell, sizeMapSpacer, trackGripDrag, visibleMapSpacer, writeShellBand, writeMapRoom, writeShellUnder } from './map-shell';
import { hubReturnChoice, paintedHubLeaf } from './hub-open';
import { householdLinkNames, hubLabel, hubOpenTarget, mergeHouseholdHubs, movedHubNote, moveHubLeft, DEFAULT_RETURN_HUB, RETURN_VISITS_BASE } from './hub-row';
import { HubFileSuggestModal } from './hub-suggester';
import { SlotOverrideModal } from './override-modal';
import { formatSlotOverride, parseSlotOverrides, SLOT_OVERRIDE_PROPERTY, type SlotOverride } from './slot-override';
import { armVisitNoteFocus, layoutVisitNotes, placeVisitNoteFocus } from './visit-display';
import { watchVisitSurface } from './visit-surface';
import { dispatchVisitPreviewRefresh, visitPreviewExtension } from './visit-live-preview';
import { pagePreviewDecision } from './page-preview';
import { isBackupPath } from './backup-folder';
import { BarPanel, type BarPanelKind } from './bar-panel';
import { pillIcons, readNavHistory, type NavHistory } from './nav-history';
import type { StripKind } from './dock-strip';
import { NAV_BAND_PX, NavSelector, fadeStripOut, springStripIn, dispatchNavTab, navGeometry, watchGlassPress, type DockEcho, type NavState, type NavTabId } from './nav-selector';
import { type LogNoteFacts } from './log-identity';
import { FadeLog, FadeTimingsModal } from './fade-log';
import { FadeFirst, HIDDEN_NAV_CLASS, keepBarsThroughPageJolt, ListScrollHide, NativeBars } from './native-bars';
import { PaneShiftWatch, PhoneChromeWatch, writeShift, type PhoneChromeState, type SideSplit } from './phone-chrome';
import { PlusMenuHook } from './plus-menu';
import { shouldHideMobileNav, shouldHideStatusBar } from './status-bar';
import { paintNoteGlanceCard } from './glance-card';
import { elementScrollbarGutterPx } from './glancable-density';
import { applyListPlace, readListPlace, type ListPlace } from './list-place';
import { keepNotePlace } from './reading-anchor';
import { RvMapView, MAP_VIEW_TYPE, mountEmbeddedMap } from './map-view';
import type { MapPin } from './map-pins';
import { buildMapPins, earthIsOn, heatModeForSort, orderByHubSort, pinLookForHub, type EarthFlags } from './map-pins';
import { shadeHeats } from './map-shade';
import { EditAttributesModal, NewRvIdentityModal, type NewRvIdentity } from './new-rv-modal';
import { PrioritySliderModal } from './priority-modal';
import { guardSideScrollers } from './swipe-guard';
import { fillStrip } from './strip-fill';
import { afterNextPaint, type ListChange } from './list-change';
import { applyStatusPriority, filterEcho, resolveStatus, sanitizeCampaignListFilter, sanitizeGender, sanitizeGenderFilter, sanitizeReturnScope, sanitizeSnoozeListFilter, statusForNewNote, type CampaignListFilter, type GenderFilter, type ReturnScope, type RvStatus, type SnoozeListFilter } from './status';
import { fitNotesBox, fitNotesBoxes, isNotesBox } from './notes-autosize';
import { clearVisitNoteCaches, installVisitNoteRelease, mountVisitNotesInSection, noteValuesFromFrontmatter, releaseClosedVisitNotes, releaseVisitNoteCaret, setActiveVisitNote } from './visit-notes-field';
import { applyExternalVisitNotes, bindVisitNoteFlush } from './visit-notes-store';
import { classifyVisitSection } from './visit-older';
import { calendarDaysSince, dateTextFromUnknown, formatDriveDate, formatGlanceableCounter, parseDriveInstant } from './dates';
import { clearInkCache } from './color-math';
import { cardPersonTitle, filenameCollision, sanitizeNoteName, stripFilenameStamp } from './note-name';
import { cacheStats, clearTileIndex, HOME_PAD_DEG, loadTileIndex } from './tile-index';
import { AccentDriftGate, calloutTypeForChoice, readAccentHsl } from './suggestion-callout';
import { forcedOutOfReading, navigatingToFile, withReadingPreview } from './reading-open';
import { readLocationFix } from './location-fix';
import { isHubPage, isReturnVisitRecord } from './rv-identity';
import { isRvDashboardNote, isRvHubNote, isRvLocatorSurface, refreshStampAgeLabels } from './rv-note-view';
import { applyHeadPin, storeFrontmatter } from './visit-paint-guard';
import { clearBadgeStrokeCache, NearbyGlancableView } from './glancable-view';
import { BulkGeocodeModal, CompanionSuggestModal, GeocodeSuggestModal, SuccessfulVisitsModal, VisitConfirmModal, collectNotes, coveragePronoun, type BulkGeocodeChoice, type CoverageDecision } from './modals';
import { PriorityNudgeModal, UrgencySnoozeModal } from './score-modals';
import { fillToastText, watchBottomToast } from './chrome-inset';
import { basenameHasStamp, maskTitleElement, rvDisplayTitle } from './stamp-mask';
import { currentReturnBucket, coveredCampaignFor, daypartAt, headingNewestIndex, parseLogBullet, readAttemptLog, stampDateTime, suggestReturnDigest, type AttemptBuckets } from './schedule';
import { SNOOZE_LABEL_PROPERTY, SNOOZE_SLATE, SNOOZE_START_PROPERTY, URGENCY_SNOOZE_PROPERTY, delayUntilNextLocalDay, formatSnoozeStart, formatSnoozeUntil, parseSnoozeUntil, snoozeActive, snoozeDaysLeft, type SnoozeChoice, type SnoozeWrite } from './snooze';
import { OnboardingModal, shouldOpenOnboarding, shouldRemindAboutKey, type OnboardingStep } from './onboarding';
import { latLonFromUnknown, validLatLon } from './distance';
import { insidePriorityFloor, urgencyAccentColor } from './scoring';
import { urgencyFromSpoke } from './row-score';
import { ageYears, registerRestroomIcons, replacePersonName } from './person-meta';
import { generalModalAccent } from './modal-chrome';
import { closeUrgencyPopovers, openUrgencyPopover } from './urgency-popover';
import { hubAccentColor, urgencyColorsFor, urgencyInk } from './urgency-palette';
import { CancelledError, RequestPacer } from './pacer';
import { redactSecrets } from './redact';
import { RVLocatorSettingTab } from './settings-tab';
import { DEFAULT_SETTINGS, FRESH_VISIT_DAYS, attemptLogFullWidth, MAP_SPLIT_MAX, clampMapSplit, defaultNearbySort, loadNearbySort, mergeSettings, NEARBY_SORT_DEFAULT, sanitizeNearbySort, type CacheEntry, type GeocodeHit, type NearbySortPreference, type RVLocatorSettings, type StoredPluginData } from './types';
import { NearbyVanillaView } from './vanilla-view';

function asKept(leaf: WorkspaceLeaf): KeeperLeaf {
	return leaf as unknown as KeeperLeaf;
}

/** The note gets a view of its own. Like before, it opens in the mode the tab was in unless the open says otherwise. */
function stateFromHub(leaf: WorkspaceLeaf, viewState: ViewState): ViewState {
	const { view } = leaf;
	if (viewState.type !== 'markdown' || !(view instanceof MarkdownView) || viewState.state?.mode != null) return viewState;
	return { ...viewState, state: { ...viewState.state, mode: view.getMode(), source: view.getState().source } };
}

function cacheValue(frontmatter: { [key: string]: unknown } | undefined, key: string): unknown {
	return frontmatter?.[key];
}

function frontmatterFromMarkdown(text: string): Record<string, unknown> | null {
	if (typeof text !== 'string') return null;
	const info = getFrontMatterInfo(text);
	const block = typeof info?.frontmatter === 'string' ? info.frontmatter : '';
	if (!info?.exists || !block.trim()) return null;
	const parsed: unknown = parseYaml(block);
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
	return parsed as Record<string, unknown>;
}

interface NearbyLayout {
	id: string;
	name: string;
	icon: IconName;
	mode: 'vanilla' | 'glancable';
	scope: NearbyScope;
}

/** Long enough to read the unfinished-setup notice and use its buttons. */
const SETUP_NUDGE_MS = 12_000;
/** How often the theme accent is re-read, and open notes' ages re-checked. */
const ACCENT_CHECK_MS = 5_000;
/** A tap's own mouse events arrive just after it. */
/** How long Search or Sort, tapped on a note, waits for the hub to open. */
const HUB_CONTROL_WAIT_MS = 6_000;
/** Reading view renders after file-open, so ages are refreshed again a little later. */
const AGE_REFRESH_DELAYS_MS = [0, 250, 1_000] as const;
/** Any folder called Templates, at any depth. Files there are someone's own templates and are never rewritten. */
const TEMPLATE_FOLDER = /(?:^|\/)templates\//i;

/** The notes boxes mount after the section renders, sometimes well after. */
const NOTES_FIT_DELAYS_MS = [0, 250, 1_000, 2_500] as const;
/**
 * The note's Home button is still dispatching its click when the sheet
 * for a companion opens. Opening in that turn lets the click land on the suggester
 * and dismiss it, so the visit logs with nobody chosen.
 */
const COMPANION_PROMPT_DELAY_MS = 40;
/** A run of taps on the sorts or the filters is saved once, this long after the last one. */
const SAVE_PICKS_MS = 400;
const SPLIT_NOTE_PAGE = '.workspace-leaf-content.is-note-map > .view-content';
/** Obsidian's own bars answer a full screen map within this. */
const SPRING_BARS_MS = 500;

const NEARBY_LAYOUTS: readonly NearbyLayout[] = [
	{ id: GLANCABLE_VIEW_TYPE, name: 'Return Visits', icon: 'smartphone', mode: 'glancable', scope: 'all' },
];

/** A page touch this recent is what sent the keyboard away. */
const PAGE_TOUCH_MS = 700;

export default class RVLocatorPlugin extends Plugin {
	settings: RVLocatorSettings = DEFAULT_SETTINGS;
	nearbySort: NearbySortPreference = defaultNearbySort();
	geocodeCache: Record<string, CacheEntry> = {};
	pacer = new RequestPacer(REQUEST_GAP_MS);
	bulkRunning = false;
	bulkAborted = false;

	private viewRefreshers = new Set<(change?: ListChange) => void>();
	private attemptBuckets = new Map<string, { mtime: number; buckets: AttemptBuckets }>();
	private persistQueued: Promise<void> = Promise.resolve();
	private creatingNewRv = false;
	private wizardOpen = false;
	private unloaded = false;
	/** One navigation repaint per frame, for the note that is actually showing. */
	private chromeFrame: number | null = null;
	private chromePaths = new Set<string>();
	private stopFieldSweep: (() => void) | null = null;
	/** True while a rename restores the mode the note already had. */
	private keepRenameMode = false;
	private glanceScrollbarKnown = false;
	private glanceScrollbarPx = 0;
	/** A setup notice is already on screen, so another view open does not stack a second one. */
	private setupNudgeOpen = false;
	private digestKeyApplied = '';
	private digestPolish = 0;
	private digestRewrite: Promise<void> = Promise.resolve();
	private accentGate = new AccentDriftGate();
	/** Last file each leaf was switched for, so a later switch to editing is kept. */
	private readingViewFor = new WeakMap<WorkspaceLeaf, string>();
	/** Note text for the campaign chip. The Log block does not have to be on screen. */
	private noteBodies = new Map<string, string>();
	private maskingStamps = false;
	/** What this plugin watches on a page or a tab, and how to stop. An entry goes when its page is closed. */
	private readonly pageWatches = new Map<HTMLElement, () => void>();
	/** Picked Geoapify hit whose formatted address was submitted unchanged. */
	private verifiedNewRvHit: GeocodeHit | null = null;
	/** The next geocode of a note this plugin just created stays quiet. */
	private quietCreateGeocode = false;
	private glancePainters = new Set<(parent: HTMLElement, path: string) => boolean>();
	private glanceWidths = new Set<() => number>();
	private glanceLayouts = new Set<{ read: () => number; root: HTMLElement | null }>();
	/** Set while Add a housemate is creating a note. That note skips geocode. */
	/** RV note that opened the hub. The first painted card with this path gets the land tint. */
	private hubArrivalPath: string | null = null;
	/** Each hub as it was left, until a return has used it. */
	private readonly hubPlaces = new Map<string, ListPlace>();
	/** The hub's own view, set aside whole while a note is open in its tab. */
	readonly hubKeeper = new HubKeeper({
		makers: () => (this.app as unknown as { viewRegistry?: ViewMakers }).viewRegistry ?? null,
		hubs: (leaf) => this.hubsIn(leaf as unknown as WorkspaceLeaf),
		landing: (leaf) => this.hubIsBack(leaf as unknown as WorkspaceLeaf),
		leaves: () => this.workspaceLeaves() as unknown as KeeperLeaf[],
		hold: (leaf, note, leave) => this.holdHubForNote(leaf as unknown as WorkspaceLeaf, note as unknown as WorkspaceLeaf['view'], leave),
		release: () => { this.arrival.finish(); },
	});
	/** A visit on its way from the hub. The hub is on screen until it is whole. */
	private readonly arrival = new NoteArrival();
	/** History is bringing a hub back from a page that is not a visit, so no card says where to land. */
	private hubReturning = false;
	/** Set only around a hub-link open, so a Quick Switcher open is not treated as a return. */
	private hubLinkOpen = false;
	/** The arrival came from the note's own hub link, which always goes to that visit's card. */
	private hubArrivalLinked = false;
	/** A direct hub open starts the list at the top. A return leaves this false. */
	private hubListAtTop = false;
	private snoozeRollTimer: number | null = null;
	private newRvCoverRelease: (() => void) | null = null;
	private homeBiasKey = '';
	private homeBiasPoint: GeocodeBias | null = null;
	/** Hub lists written before the metadata cache catches up, so the chip row updates immediately. */
	private hubOverride = new Map<string, unknown>();
	/** Visit Facts written by a visit, used until the metadata cache catches up. */
	private visitPaint = new Map<string, VisitPaint>();
	/** Status, priority, and snooze written before a stale `changed` event. */
	private headPin = new Map<string, Record<string, unknown>>();
	/** Frontmatter from metadataCache 'changed', not a read that raced the update. */
	private cachedFrontmatter = new Map<string, Record<string, unknown>>();
	/** New RV focus waits for the open sheet to close. No clock while it is open. */
	private pendingNewRvPath: string | null = null;
	private armedNewRvPath: string | null = null;
	private armedNewRvEl: HTMLElement | null = null;
	private stopVisitFocus: (() => void) | null = null;
	private noteMapResize: ResizeObserver | null = null;
	/** Address typed into the custom box before the cache catches up. */
	private addressOverride = new Map<string, string>();
	/** Value already handed to an in-flight address write. Blocks blur+change doubles. */
	private addressCommit = new Map<string, string>();
	/** RV-B104. Other people's .base files get no bar and no hub handling. */
	private readonly rvBases = new RvBaseIndex();
	/** The words of the notes, for the hub search. Empty until search first opens. */
	readonly noteTexts = new NoteTextIndex(async (path) => {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return null;
		return { body: await this.app.vault.cachedRead(file), frontmatter: this.noteFrontmatter(path) };
	});
	/** One campaign at a time. Null when none is saved. */
	campaign: CampaignRecord | null = null;
	/** Coverage answers collected beside the companion prompt, keyed by note path. */
	private coverageDecisions = new Map<string, CoverageDecision>();
	/** From layout ready until unload. The selector exists only on an iPhone. */
	private navSelector: NavSelector | null = null;
	/** A later tray tap cancels a search or sort that is still waiting for the hub. */
	private hubControlTurn = 0;
	private plusMenu: PlusMenuHook | null = null;

	async onload(): Promise<void> {
		registerRestroomIcons();
		await this.loadPluginData();
		this.installReadingModeOpen();
		this.bindViewportBand();
		this.scheduleSnoozeDayRoll();
		this.register(() => {
			if (this.snoozeRollTimer == null) return;
			window.clearTimeout(this.snoozeRollTimer);
			this.snoozeRollTimer = null;
		});
		this.addSettingTab(new RVLocatorSettingTab(this.app, this));
		this.registerHoverLinkSource(HOVER_SOURCE, {
			display: 'RV Locator',
			defaultMod: false,
		});

		this.addCommand({
			id: 'new-rv',
			name: 'New return visit',
			icon: 'user-plus',
			callback: () => { void this.createNewRv(); },
		});
		if (Platform.isDesktop) {
			this.addRibbonIcon('user-plus', 'New return visit', () => { void this.createNewRv(); });
		}

		this.addCommand({
			id: 'geocode-current-note',
			name: 'Geocode current note',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				const available = !!file && file.extension === 'md';
				if (available && !checking) void this.geocodeCurrent();
				return available;
			},
		});

		this.addCommand({
			id: 'bulk-geocode',
			name: 'Bulk geocode folder/vault',
			callback: () => {
				const modal = new BulkGeocodeModal(this.app, this, (choice, report) => this.runBulk(choice, report));
				modal.open();
			},
		});

		this.addCommand({
			id: 'fill-successful-visits',
			name: 'Fill Successful Visits from Visits',
			callback: () => {
				const modal = new SuccessfulVisitsModal(this.app, this, (choice, report) => this.runSuccessfulVisitsFill(choice, report));
				modal.open();
			},
		});

		this.addCommand({
			id: 'create-base',
			name: 'Create Return Visits.base',
			callback: () => { void this.createBaseByCommand(); },
		});

		for (const [id, name, outcome] of [['log-home', 'Log Home', 'home'], ['log-not-home', 'Log Not home', 'miss']] as const) {
			this.addCommand({
				id,
				name,
				checkCallback: (checking) => {
					const file = this.activeMarkdownFile();
					if (!file || !isRvDashboardNote(this.noteFrontmatter(file.path))) return false;
					if (!checking) void this.writeVisit(file, outcome).catch((error: unknown) => { new Notice(this.friendlyError(error)); });
					return true;
				},
			});
		}

		this.addCommand({
			id: 'log-past-visit',
			name: 'Log past visit',
			checkCallback: (checking) => {
				const file = this.activeReturnVisit();
				if (file && !checking) this.promptPastVisit(file);
				return file != null;
			},
		});

		this.addCommand({
			id: 'edit-visit',
			name: 'Edit or delete a visit',
			checkCallback: (checking) => {
				const file = this.activeReturnVisit();
				if (file && !checking) void this.pickVisit(file);
				return file != null;
			},
		});

		this.addCommand({
			id: 'archive-rv',
			name: 'Archive or unarchive RV',
			checkCallback: (checking) => {
				const file = this.activeReturnVisit();
				if (file && !checking) this.confirmArchive(file);
				return file != null;
			},
		});

		this.addCommand({
			id: 'link-households',
			name: 'Link households',
			callback: () => { void this.linkAllHouseholds(); },
		});

		this.addCommand({
			id: 'add-housemate',
			name: 'Add a housemate',
			checkCallback: (checking) => {
				const file = this.activeReturnVisit();
				if (file && !checking) void this.addHousemate(file);
				return file != null;
			},
		});

		const registered = NEARBY_LAYOUTS.map((layout) => this.registerBasesView(layout.id, {
			name: layout.name,
			icon: layout.icon,
			factory: (controller, containerEl) => layout.mode === 'vanilla'
				? new NearbyVanillaView(controller, containerEl, this, layout.id, layout.scope)
				: new NearbyGlancableView(controller, containerEl, this, layout.id, layout.scope),
		}));
		if (registered.some((ok) => !ok)) {
			new Notice('Turn on the Bases core plugin to use Nearby.');
		}
		this.registerView(MAP_VIEW_TYPE, (leaf) => new RvMapView(leaf, this));
		bindVisitNoteFlush((path, writes) => {
			const file = this.app.vault.getFileByPath(path);
			if (!(file instanceof TFile) || this.unloaded) return;
			void this.app.fileManager.processFrontMatter(file, (data) => {
				const record = data as Record<string, unknown>;
				for (const [key, value] of Object.entries(writes)) record[key] = value;
				this.pinFrontmatter(file.path, record);
			});
		});
		const openVisitMenuFromStamp = (evt: Event): void => {
			const detail = (evt as CustomEvent<{ when?: number; event?: MouseEvent }>).detail;
			if (!detail || typeof detail.when !== 'number') return;
			const node = evt.target instanceof HTMLElement ? evt.target : null;
			const path = (node && this.pathForSurface(node)) || this.app.workspace.getActiveFile()?.path || '';
			if (!path) return;
			this.openVisitMenu(path, {
				when: new Date(detail.when),
				home: true,
				ordinal: 0,
				fileLine: null,
			}, detail.event ?? (evt as MouseEvent));
		};
		window.addEventListener('rv-open-visit-menu', openVisitMenuFromStamp);
		this.register(() => window.removeEventListener('rv-open-visit-menu', openVisitMenuFromStamp));
		this.registerEditorExtension(visitPreviewExtension(
			() => ({
				collapseOlder: this.settings.collapseOlderVisits,
				limit: this.settings.visibleVisitCount,
			}),
			(view) => this.pathForSurface(view.dom) || this.app.workspace.getActiveFile()?.path || '',
			(dom) => {
				const path = this.pathForSurface(dom) || this.app.workspace.getActiveFile()?.path || '';
				if (!path) return;
				const file = this.app.vault.getFileByPath(path);
				const front = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
				applyExternalVisitNotes(path, noteValuesFromFrontmatter(front ?? null));
				applyLiveUrgency(dom, path, this.noteChromeHost(), true);
			},
		));

		// Runs before any other plugin reads the button line, so the note's buttons are always this plugin's.
		this.registerMarkdownPostProcessor((element, context) => {
			renderNativeVisitButtons(element, (id) => { this.runVisitButton(id, context.sourcePath); });
		}, -100);
		this.register(readVisitNamesFrom((path) => this.noteBodies.get(path)));
		this.registerMarkdownPostProcessor((element, context) => {
			const path = context.sourcePath;
			// The text this section was made from. With it the names and the campaigns are right the first time.
			const source = context.getSectionInfo(element)?.text;
			if (source) this.noteBodies.set(path, source);
			const coveredFor = (when: Date, line = -1, domIndex = 0): string | null => {
				if (!this.noteBodies.has(path)) return null;
				const body = this.noteBodies.get(path) ?? '';
				const newestIndex = line >= 0 ? headingNewestIndex(body, when, line) : domIndex;
				return coveredCampaignFor(body, when, newestIndex);
			};
			applyLiveUrgency(element, path, this.noteChromeHost());
			const hasCallout = element.classList.contains('callout') || element.querySelector('.callout') != null;
			decorateAttemptLog(element, hasCallout ? this.suggestionCalloutType() : undefined);
			refreshStampAgeLabels(element);
			this.decorateOpenNote(element, path);
			if (this.pendingNewRvPath === path) {
				const file = this.app.vault.getFileByPath(path);
				if (file) this.armNewRvFocus(file);
			}
			const reading = element.closest('.markdown-preview-view, .markdown-reading-view');
			if (reading instanceof HTMLElement) reading.dataset.rvNoteFile = path;
			element.dataset.rvNoteFile = path;
			decorateVisitControls(
				element,
				() => context.getSectionInfo(element)?.lineStart ?? null,
				(target, evt) => this.openVisitMenu(path, target, evt),
				coveredFor,
				this.logNoteFacts(path),
			);
			applyLiveUrgency(element, path, this.noteChromeHost());
			const info = context.getSectionInfo(element);
			const body = this.noteBodies.get(path) ?? '';
			if (info && body) {
				classifyVisitSection(element, path, body, info.lineStart, info.lineEnd, {
					limit: this.settings.visibleVisitCount,
					collapseOlder: this.settings.collapseOlderVisits,
				});
			}
			mountVisitNotesInSection(element, context, this.app);
			const file = this.app.vault.getFileByPath(path);
			if (file && !this.noteBodies.has(path)) this.rememberNoteText(file);
			this.bindVisitSurface(element, path);
			this.settleSection(path, element);
		});

		this.registerDomEvent(document, 'input', (evt) => {
			if (isNotesBox(evt.target)) fitNotesBox(evt.target);
		});
		this.registerDomEvent(document, 'focusin', (evt) => {
			if (isNotesBox(evt.target)) fitNotesBox(evt.target);
		});
		this.registerDomEvent(window, 'resize', () => this.scheduleNotesFit());
		ensureIconAlias('rotate-ccw-clock', 'history');
		const longPress = new VisitButtonLongPress();
		this.registerDomEvent(document, 'touchstart', (evt) => longPress.start(evt), { passive: true });
		for (const type of ['touchend', 'touchmove', 'touchcancel'] as const) {
			this.registerDomEvent(document, type, () => longPress.cancel(), { passive: true });
		}
		this.registerDomEvent(document, 'mouseover', (evt) => longPress.hover(evt));
		this.registerDomEvent(document, 'click', (evt) => longPress.swallow(evt), { capture: true });
		this.registerDomEvent(document, 'contextmenu', (evt) => longPress.swallow(evt), { capture: true });
		this.registerDomEvent(document, 'mouseover', (evt) => this.suppressPagePreview(evt), { capture: true });
		this.applyLayoutClasses();

		this.app.workspace.onLayoutReady(() => {
			this.startNavigation();
			this.watchBases();
			// While the vault loads, Obsidian reports every existing file as created.
			// Listening before now would rewrite the digest of every RV note at launch.
			this.registerEvent(this.app.vault.on('create', (file) => {
				if (!(file instanceof TFile) || file.extension !== 'md') return;
				void this.watchCreatedDigest(file);
			}));
			void this.startOnboarding();
			void this.applyDigestPolish();
			this.checkAccent();
			this.onNoteOpened(this.app.workspace.getActiveFile());
		});
		this.registerEvent(this.app.workspace.on('file-open', (file) => this.onNoteOpened(file)));
		this.registerEvent(this.app.workspace.on('active-leaf-change', () => {
			const active = this.app.workspace.getActiveFile();
			setActiveVisitNote(active?.path ?? '');
			if (active) void this.openInReadingView(active, false);
			this.scheduleAgeRefresh();
			this.applyLayoutClasses();
			this.maskFilenameStamps();
			this.paintShownNote();
		}));
		this.registerEvent(this.app.metadataCache.on('changed', (file, data, cache) => {
			// The file string is the write that just landed. getFileCache() can
			// still be the previous frontmatter for this turn.
			let frontmatter: Record<string, unknown> | undefined;
			if (typeof data === 'string') frontmatter = frontmatterFromMarkdown(data) ?? undefined;
			if (!frontmatter && cache && typeof cache === 'object' && 'frontmatter' in cache) {
				const fromCache = (cache as { frontmatter?: Record<string, unknown> }).frontmatter;
				if (fromCache) frontmatter = fromCache;
			}
			if (file instanceof TFile && frontmatter) {
				const pin = this.visitPaint.get(file.path);
				const decision = storeFrontmatter(frontmatter, pin ? visitPaintRecord(pin) : null);
				if (applyHeadPin(decision.stored, this.headPin.get(file.path) ?? null)) this.headPin.delete(file.path);
				this.cachedFrontmatter.set(file.path, decision.stored);
				clearGlanceHold();
				if (decision.clearPin) this.visitPaint.delete(file.path);
				applyExternalVisitNotes(file.path, noteValuesFromFrontmatter(decision.stored));
			}
			const active = this.app.workspace.getActiveFile();
			if (!active || file.path === active.path) this.applyLayoutClasses();
			if (file instanceof TFile) {
				this.hubKeeper.touch(file.path);
				this.rememberNoteText(file);
				void this.noteTexts.changed(file.path);
			}
			this.maskFilenameStamps();
			const repaint = (): void => {
				if (this.unloaded) return;
				this.repaintOpenUrgency();
				this.refreshOpenNoteChrome();
			};
			repaint();
			window.requestAnimationFrame(repaint);
		}));
		this.registerEvent(this.app.vault.on('modify', (file) => {
			if (file instanceof TFile && file.extension === 'md') this.rememberNoteText(file);
		}));
		const onOpenVisit = (evt: Event): void => {
			const detail = (evt as CustomEvent<{ target?: VisitTarget; event?: MouseEvent }>).detail;
			const path = this.app.workspace.getActiveFile()?.path;
			if (!path || !detail?.target || !detail.event) return;
			this.openVisitMenu(path, detail.target, detail.event);
		};
		document.addEventListener('rv-open-visit', onOpenVisit);
		this.register(() => document.removeEventListener('rv-open-visit', onOpenVisit));
		this.installStampMask();
		this.registerEvent(this.app.workspace.on('css-change', () => {
			clearInkCache();
			clearBadgeStrokeCache();
			for (const callback of this.viewRefreshers) callback();
			for (const canvas of this.mapCanvases) canvas.reloadPins?.();
			this.repaintOpenUrgency();
			window.requestAnimationFrame(() => this.repaintOpenUrgency());
		}));
		this.registerEvent(this.app.workspace.on('layout-change', () => {
			// Obsidian can build its phone navigation after us, or build it again.
			this.plusMenu?.sync();
			this.hubKeeper.sweep();
			this.releasePageWatches();
			this.scheduleAgeRefresh();
			this.releaseClosedVisitNotes();
			this.syncNoteHubBar();
		}));
		this.registerDomEvent(document, 'pointerdown', () => { this.lastTouch = Date.now(); }, { capture: true });
		for (const name of ['keyboardWillHide', 'keyboardDidShow']) {
			const heard = (event: Event): void => {
				if (name === 'keyboardWillHide') this.keyboardLeft(event);
				else this.keyboardCame();
			};
			window.addEventListener(name, heard);
			this.register(() => { window.removeEventListener(name, heard); });
		}
		this.registerDomEvent(document, 'visibilitychange', () => {
			if (document.hidden) this.savePicksNow();
			this.resumeMapShell();
		});
		this.registerDomEvent(window, 'pagehide', () => { this.savePicksNow(); });
		this.registerDomEvent(window, 'pageshow', () => { this.resumeMapShell(); });
		this.registerEvent(this.app.workspace.on('css-change', () => {
			this.recolorOpenSuggestions();
			this.checkAccent();
		}));
		this.registerInterval(window.setInterval(() => {
			this.checkAccent();
			this.refreshOpenAges();
		}, ACCENT_CHECK_MS));
		this.digestKeyApplied = this.digestKey();
	}

	private phoneChrome: PhoneChromeWatch | null = null;

	/** Our floating controls sit over the page, so they have to know when a drawer moves it. */
	private watchPhoneChrome(): void {
		if (!Platform.isPhone || this.phoneChrome) return;
		const { workspace } = this.app;
		this.phoneChrome = new PhoneChromeWatch(document, this.shellContainer(), () => ({
			left: workspace.leftSplit as SideSplit | null,
			right: workspace.rightSplit as SideSplit | null,
		}), (next, before) => { this.phoneChromeChanged(next, before); });
		this.register(() => {
			this.phoneChrome?.stop();
			this.phoneChrome = null;
			this.paneShift.stop();
			document.body.classList.remove('rv-sidebar-open');
			this.nativeBars.restore();
		});
		this.phoneChrome.start();
	}

	/** Obsidian's buttons ride with the page while a drawer moves it. The map, its buttons, the capsule, and the strip do the same. */
	private readonly paneShift = new PaneShiftWatch(
		() => (this.app.workspace.rootSplit as unknown as { containerEl?: HTMLElement } | undefined)?.containerEl ?? null,
		() => this.sidebarOpen(),
		(x) => {
			this.navSelector?.setShift(x);
			writeShift(this.appBar, x);
			writeShift(this.mapShell?.root, x);
		},
	);

	private readonly nativeBars = new NativeBars(
		() => (this.app as App & { mobileNavbar?: unknown }).mobileNavbar,
		() => document.body,
	);
	/** A full screen map is on the phone. */
	private fullMapShown = false;
	/** A full screen map keeps the bars away, whatever Obsidian does with them. An open drawer is the exception. */
	private phoneChromeChanged(next: PhoneChromeState, before: PhoneChromeState): void {
		if (before.hiddenNav && !next.hiddenNav) this.nativeBars.noteShown();
		if (this.fullMapShown && !next.hiddenNav && !next.sidebar) this.nativeBars.hide();
		this.syncPhoneChrome(next.sidebar !== before.sidebar);
	}

	/** Until then the capsule goes or comes with a full screen map, not with a scroll. */
	private springUntil = 0;
	/** What the capsule last followed. Bars that moved since then are moving beside it. */
	private followedBars = false;

	/** Full screen is a deliberate tap, so this ignores Obsidian's Automatic full screen setting. */
	private syncFullMapBars(on: boolean): void {
		if (on === this.fullMapShown) return;
		this.fullMapShown = on;
		this.springUntil = Date.now() + SPRING_BARS_MS;
		if (!on) this.nativeBars.restore();
		else if (!this.sidebarOpen()) this.nativeBars.hide();
		this.syncPhoneChrome(false);
	}

	/**
	 * Obsidian brings its bars back when a press reaches the window. On a full
	 * screen map the press stops one step before that. Everything in the page
	 * has already heard it.
	 */
	private holdFullMapTaps(): void {
		this.registerDomEvent(document, 'mousedown', (event) => {
			if (this.fullMapShown && !this.sidebarOpen()) event.stopPropagation();
		});
	}

	private barsLead: FadeFirst | null = null;
	private readonly fadeLog = new FadeLog();

	/** Scrolling the hub list, or a note over a split map, hides the bars as scrolling any other note does, under the same Obsidian setting. */
	private watchListScroll(): void {
		const vault = this.app.vault as typeof this.app.vault & { getConfig?: (key: string) => unknown };
		const lead = new FadeFirst(
			this.nativeBars,
			(away) => this.navSelector?.setAway(away || this.fullMapShown, 'ahead'),
			() => {
				// The bars just moved. The watcher hears of it later, and its old answer would turn the fade around.
				this.phoneChrome?.check();
				this.syncPhoneChrome(false);
			},
			window,
			() => this.navSelector?.fade() ?? null,
			this.fadeLog,
		);
		this.barsLead = lead;
		const rule = new ListScrollHide(() => {
			if (!this.phoneNavOn() || this.fullMapShown || this.sidebarOpen()) return false;
			if ((Platform as { mobileSoftKeyboardVisible?: boolean }).mobileSoftKeyboardVisible) return false;
			return typeof vault.getConfig === 'function' && vault.getConfig('autoFullScreen') === true;
		}, lead);
		this.register(() => { lead.stop(); });
		const listOf = (event: Event): Element | null => {
			const target = event.target as Element | null;
			// Beside a split map the page around a note scrolls, in Reading view and in the editor. Obsidian only follows the note inside it.
			return typeof target?.closest === 'function' ? target.closest(`.rv-locator-scroll, ${SPLIT_NOTE_PAGE}`) : null;
		};
		this.registerDomEvent(document, 'touchmove', (event) => {
			const list = listOf(event);
			if (list) rule.touch(list);
		}, { capture: true, passive: true });
		this.registerDomEvent(document, 'scroll', (event) => {
			const list = listOf(event);
			if (list && list === event.target) {
				rule.scroll(list, event.timeStamp);
				this.fadeLog.scrolled(event.timeStamp, () => rule.speed(event.timeStamp));
			}
			// Obsidian's own listener runs after this one. The frame callback runs after both, before the paint.
			else if (!list && !this.fullMapShown) keepBarsThroughPageJolt(event.target as Element | null, this.nativeBars, (check) => { window.requestAnimationFrame(check); });
		}, { capture: true, passive: true });
	}

	/**
	 * A drawer pushes the page aside, and what floats over the page goes with it.
	 * None of it takes a touch until the drawer is closed, so a tap or a swipe on
	 * the strip reaches Obsidian.
	 */
	private syncPhoneChrome(sidebarMoved = true): void {
		const chrome = this.phoneChrome?.current();
		const sidebar = chrome?.sidebar === true;
		if (!this.barsLead?.leading()) {
			const barsAway = document.body.classList.contains(HIDDEN_NAV_CLASS);
			const cue = barsAway === this.followedBars || Date.now() < this.springUntil ? 'alone' : 'beside';
			this.followedBars = barsAway;
			void this.navSelector?.setAway(chrome?.hiddenNav === true || chrome?.toolbar === true || this.fullMapShown, cue);
		}
		if (!sidebarMoved) return;
		if (sidebar) {
			this.navSelector?.dismiss();
			for (const canvas of this.mapCanvases) canvas.releaseTouches?.();
			this.paneShift.follow();
		}
		document.body.classList.toggle('rv-sidebar-open', sidebar);
		if (!sidebar && (this.hubMapOpen || this.noteMapOpen)) this.followMapShell();
	}

	private sidebarOpen(): boolean {
		return this.phoneChrome?.current().sidebar === true;
	}

	private startNavigation(): void {
		if (this.unloaded) return;
		this.watchPhoneChrome();
		this.plusMenu = new PlusMenuHook({
			ios: () => Platform.isIosApp,
			enabled: () => !this.unloaded,
			navbar: () => (this.app as App & { mobileNavbar?: unknown }).mobileNavbar,
			nativeChrome: () => (this.app as App & { nativeChrome?: unknown }).nativeChrome,
			createNewRv: () => { void this.createNewRv(); },
		});
		this.plusMenu.sync();
		if (!Platform.isIosApp || !Platform.isPhone) return;
		this.navSelector = new NavSelector((id, state) => { this.onNavTab(id, state); }, document, () => pillIcons(this.tabHistory()), (picked) => {
			// The tray takes the strip's place. Closing it does not bring the old panel back.
			if (picked === null || picked !== this.barPanel.kind) this.barPanel.close();
		}, () => {
			if (!this.barPanel.kind) return false;
			// A search or sort that is still waiting for its hub is not wanted any more either.
			this.hubControlTurn += 1;
			this.barPanel.close();
			return true;
		}, () => { (this.app.workspace.leftSplit as unknown as { expand?(): void } | null)?.expand?.(); }, () => this.panelYields());
		this.register(watchGlassPress(document));
		this.register(guardSideScrollers(document));
		this.watchListScroll();
		// No button and no command. Whoever tunes the fade on a phone opens obsidian://rv-fade-timings.
		this.registerObsidianProtocolHandler('rv-fade-timings', () => { new FadeTimingsModal(this.app, this.fadeLog).open(); });
		this.holdFullMapTaps();
		this.syncPhoneChrome();
		this.syncNav();
		// The native pill gains and loses back and forward as the tab moves through its history.
		const refresh = (): void => { this.navSelector?.refresh(); };
		this.registerEvent(this.app.workspace.on('file-open', refresh));
		this.registerEvent(this.app.workspace.on('active-leaf-change', refresh));
		this.registerEvent(this.app.workspace.on('layout-change', refresh));
	}

	/** The history of the tab on screen, also while a sidebar or a sheet has the focus. */
	private tabHistory(): NavHistory | null {
		return readNavHistory(this.app.workspace.getMostRecentLeaf());
	}

	/** The capsule replaces the bar's five tabs. Android, iPad, and desktop keep the bar. */
	private phoneNavOn(): boolean {
		return !this.unloaded && Platform.isIosApp && Platform.isPhone;
	}

	/**
	 * The capsule shows exactly where the bar would. The dock has five buttons and
	 * no New: that is in Obsidian's + menu and in the command.
	 */
	private syncNav(): void {
		const nav = this.navSelector;
		if (!nav) return;
		const bar = this.appBar;
		if (!this.phoneNavOn() || !bar?.isConnected || bar.classList.contains('is-away')) {
			this.syncFullMapBars(false);
			// Another page has the screen. The capsule fades out as it does for a scroll.
			if (this.phoneNavOn()) nav.leave();
			else nav.show(null);
			return;
		}
		const note = this.barSurfaceNow === 'note';
		const fullMap = this.hubMapFullscreen && (this.hubMapOpen || this.noteMapOpen);
		this.syncFullMapBars(fullMap);
		nav.show({
			surface: fullMap ? 'map' : note ? 'visit' : 'hub',
			path: note ? this.barNotePath : '',
			on: this.navSwitchedOn(),
			accent: note && !fullMap
				? this.noteBarAccent(this.barNotePath)
				: hubAccentColor(this.settings.urgencyPalette, this.settings.urgencyCustomColors),
			echo: this.dockEcho(),
		});
	}

	/** What is open on this screen. Read fresh each time, so it cannot go stale. */
	private navSwitchedOn(): NavTabId[] {
		const on: NavTabId[] = [];
		if (this.hubMapOpen || this.noteMapOpen) on.push('map');
		const { kind } = this.barPanel;
		if (kind === 'sort' || kind === 'filter') on.push(kind);
		return on;
	}

	/**
	 * Filter, Sort, and Campaign say what is in force. There is always a sort, so
	 * Sort always says it. A list sorted by a column with no button says Sort.
	 */
	private dockEcho(): Partial<Record<NavTabId, DockEcho>> {
		const echo: Partial<Record<NavTabId, DockEcho>> = {};
		const filter = filterEcho({
			status: this.settings.returnScope,
			campaign: this.campaignFilterNow(),
			snooze: this.settings.snoozeListFilter,
			gender: this.settings.genderFilter,
		});
		if (filter) echo.filter = filter;
		const { direction } = this.nearbySort;
		const preset = presetOf(this.nearbySort);
		if (preset) echo.sort = { label: preset.short, arrow: sortArrow(preset, direction), spoken: sortPresetChipLabel(preset, direction) };
		if (this.campaign && this.campaignOn()) echo.campaign = { label: this.campaign.name };
		return echo;
	}

	/** Sort, Filter, and an empty search close on a tap beside them and leave with the capsule. Found cards keep their search. */
	private panelYields(): boolean {
		const { kind } = this.barPanel;
		if (!kind) return false;
		if (kind !== 'search') return true;
		return !this.appBar?.querySelector<HTMLInputElement>(':scope > .rv-locator-search-slot input, :scope > * input')?.value.trim();
	}

	/** For the map, which hears of a tap before any click. */
	tookTap(event: Event): boolean {
		return this.navSelector?.tookTap(event) === true;
	}

	/** Every tap that opens a map asks for the compass, so the heading is there from the start. iOS asks once until it is closed. */
	private askCompass(): void {
		const view = this.shellContainer().ownerDocument?.defaultView;
		if (view && !this.settings.distanceTest) compassOf(view).ask();
	}

	private onNavTab(id: NavTabId, state: NavState): void {
		const turn = this.hubControlTurn += 1;
		if (id !== 'map' && id !== 'hub') {
			this.goToTab(id, state);
			return;
		}
		// Now, inside the tap. After the next paint iOS no longer counts it as one.
		if (id === 'map' && !state.on?.includes('map')) this.askCompass();
		// A map or a page takes the browser a while. The dock is on its way down before that starts, or it
		// would stand still and then be gone.
		afterNextPaint(window, () => { if (!this.unloaded && turn === this.hubControlTurn) this.goToTab(id, state); });
	}

	private goToTab(id: NavTabId, state: NavState): void {
		dispatchNavTab(id, state, {
			leaveFullMap: () => { this.setHubMapFullscreen(false); },
			openHub: (path) => { this.openNoteHub(path); },
			openStrip: (control) => { this.openStripHere(control); },
			toggleMap: (path) => { void this.openMapSoon(path || undefined); },
			openCampaign: () => { this.openCampaignModal(); },
		});
	}

	/** The filters or the sorts of the page on screen. On a hub this waits for its list. Over a note they open in place. */
	private openStripHere(control: 'filter' | 'sort'): void {
		if (this.barSurfaceNow === 'note' && !this.barIsHeld()) {
			this.openNoteStrip(control);
			return;
		}
		const turn = this.hubControlTurn;
		const until = Date.now() + HUB_CONTROL_WAIT_MS;
		const attempt = (): void => {
			if (this.unloaded || turn !== this.hubControlTurn) return;
			const landed = this.barSurfaceNow !== 'note' && !this.barIsHeld();
			const openers = control === 'filter' ? this.hubFilterOpeners : this.hubSortOpeners;
			if (landed && openers.ask(activeLeafElement(this.app.workspace, document))) return;
			if (Date.now() < until) window.requestAnimationFrame(attempt);
		};
		attempt();
	}

	/** Holds the strip that is open over a note. */
	private readonly noteStripOwner = {};

	/** The note stays. What is picked here is in force on the hub when it is next on screen. */
	private openNoteStrip(kind: 'filter' | 'sort'): void {
		const close = (): void => {
			this.barPanel.closed(kind, this.noteStripOwner);
			this.closeBarSort();
		};
		const paint = (): void => {
			const bar = this.sortBarHost(kind);
			bar.style.setProperty('--rv-nav-accent', this.noteBarAccent(this.barNotePath));
			fillStrip(bar, kind, this, {
				sort: () => this.nearbySort,
				repaint: () => {
					if (kind === 'filter') this.filtersPicked = true;
					if (this.barPanel.heldBy(this.noteStripOwner)) paint();
				},
				close: () => { this.backToTray(close); },
			});
		};
		this.barPanel.open(kind, this.noteStripOwner, close);
		paint();
	}

	private layoutLeft = false;

	/** Body classes for the center-align toggles and the Attempt Log width. */
	applyLayoutClasses(): void {
		const on = !this.unloaded;
		// A copy that was replaced clears the page once. A late call from it must not undo the new copy's.
		if (this.layoutLeft) return;
		this.layoutLeft = !on;
		const body = document.body;
		body.toggleClass('rv-iphone', on && Platform.isIosApp && Platform.isPhone);
		body.toggleClass('rv-phone-nav', this.phoneNavOn());
		body.toggleClass('rv-center-dashboard', on && this.settings.centerDashboard);
		body.toggleClass('rv-center-visit-notes', on && this.settings.centerVisitNotes);
		body.toggleClass('rv-center-suggestions', on && this.settings.centerSuggestions);
		body.toggleClass('rv-attempt-log-wide', on && attemptLogFullWidth(this.settings));
		body.toggleClass('rv-wide-quick-facts', on && this.settings.wideQuickFacts);
		body.toggleClass('rv-wide-hubs', on && this.settings.wideHubsAddress);
		body.toggleClass('rv-wide-visit-buttons', on && this.settings.wideVisitButtons);
		body.toggleClass('rv-suggestions-outside-left', on && this.settings.leftAlignSuggestionBullets);
		body.toggleClass('rv-full-width-callout', on && this.settings.fullWidthCallout);
		const mapOpen = on && (this.hubMapOpen || this.noteMapOpen);
		body.toggleClass('rv-map-open', mapOpen);
		if (!mapOpen) writeMapRoom(body.ownerDocument, 0);
		body.toggleClass('rv-hide-statusbar', on && shouldHideStatusBar(this.noteHidesStatusBar(), this.settings.hideStatusBar, this.standaloneBaseOpen()));
		body.toggleClass('rv-hide-mobile-nav', on && !this.phoneNavOn() && shouldHideMobileNav(this.activeLocatorSurface(), this.standaloneBaseOpen()));
		this.paintHubAccent();
		this.syncNoteHubBar();
	}

	/** Band 0 of the active palette. Hub chrome and the note bar read `--rv-hub-accent`. */
	private paintHubAccent(): void {
		const color = hubAccentColor(this.settings.urgencyPalette, this.settings.urgencyCustomColors);
		document.documentElement.style.setProperty('--rv-hub-accent', color);
		document.body?.style.setProperty('--rv-hub-accent', color);
		this.paintBarAccent();
	}

	/**
	 * Hub and base chrome, including the bar and menus outside the view, use
	 * band 0. A note bar uses that note's urgency, and leaving the note clears it.
	 */
	private paintBarAccent(): void {
		const body = document.body;
		const root = document.documentElement;
		root.style.removeProperty('--rv-urgency-accent');
		body?.style.removeProperty('--rv-urgency-accent');
		const workspace = document.querySelector('.workspace');
		if (workspace instanceof HTMLElement) workspace.style.removeProperty('--rv-urgency-accent');
		const bar = this.appBar;
		if (this.barSurfaceNow !== 'note') {
			body?.classList.add('rv-hub-chrome');
			body?.classList.remove('rv-note-chrome');
			if (bar) paintSurfaceAccent(bar, 'hub', hubAccentColor(this.settings.urgencyPalette, this.settings.urgencyCustomColors));
			return;
		}
		body?.classList.remove('rv-hub-chrome');
		body?.classList.add('rv-note-chrome');
		if (!bar) return;
		paintSurfaceAccent(bar, 'note', this.noteBarAccent(this.barNotePath));
	}

	private noteBarAccent(path: string): string {
		const nodes = document.querySelectorAll('.workspace-leaf-content.is-rv-note, .is-rv-note');
		for (let index = 0; index < nodes.length; index += 1) {
			const node = nodes[index];
			if (!(node instanceof HTMLElement)) continue;
			const painted = node.style.getPropertyValue('--rv-urgency-accent').trim();
			if (painted) return painted;
		}
		return '';
	}

	private embedRefitters = new Set<() => void>();

	/** Window and keyboard changes rewrite the viewport height before the next paint. */
	private bindViewportBand(): void {
		const apply = (): void => {
			if (this.unloaded) return;
			writeViewportHeight(document, viewportHeightPx(window));
			for (const refit of this.embedRefitters) {
				try { refit(); } catch { /* A torn-down view must not block the bar. */ }
			}
			this.followAppBar();
		};
		window.addEventListener('resize', apply);
		window.visualViewport?.addEventListener('resize', apply);
		window.visualViewport?.addEventListener('scroll', apply);
		this.register(() => {
			window.removeEventListener('resize', apply);
			window.visualViewport?.removeEventListener('resize', apply);
			window.visualViewport?.removeEventListener('scroll', apply);
		});
		apply();
	}

	registerEmbedRefit(refit: () => void): () => void {
		this.embedRefitters.add(refit);
		return () => { this.embedRefitters.delete(refit); };
	}

	private lastTouch = 0;

	/**
	 * The app's own X over the keyboard closes it, and search with it. That button
	 * is not part of the page, so the page hears no touch. A touch on the page that
	 * sends the keyboard away, such as one on a found card, leaves the results up.
	 */
	private keyboardLeft(event: Event): void {
		if (this.unloaded || document.hidden || !this.phoneNavOn() || this.barPanel.kind !== 'search') return;
		if ((event as Event & { hasPhysicalKeyboard?: boolean }).hasPhysicalKeyboard) return;
		if (Date.now() - this.lastTouch < PAGE_TOUCH_MS) return;
		this.barPanel.close();
	}

	/** The part of a note above a small map gets shorter. The box being typed in stays in it. */
	private keyboardCame(): void {
		const field = document.activeElement;
		if (!this.noteMapOpen || !(field instanceof HTMLElement) || !field.matches('textarea, input')) return;
		const page = field.closest('.workspace-leaf-content.is-note-map > .view-content');
		if (page && field.getBoundingClientRect().bottom > page.getBoundingClientRect().bottom) field.scrollIntoView({ block: 'nearest' });
	}

	/** The hub bar on each open RV note. A hub leaf keeps its own bar. */
	private syncNoteHubBar(): void {
		for (const leaf of this.workspaceLeaves()) {
			const view = leaf.view as { containerEl?: HTMLElement; file?: TFile | null } | undefined;
			const content = view?.containerEl;
			if (!(content instanceof HTMLElement)) continue;
			const file = view instanceof MarkdownView && view.file instanceof TFile ? view.file : null;
			const data = file ? (this.cachedFrontmatter.get(file.path) ?? this.app.metadataCache.getFileCache(file)?.frontmatter) : null;
			const record = (data ?? null) as Record<string, unknown> | null;
			const surface = Boolean(file && isRvLocatorSurface(record));
			let host = content;
			if (!content.classList.contains('workspace-leaf-content') && typeof content.closest === 'function') {
				const leafEl = content.closest('.workspace-leaf-content');
				if (leafEl instanceof HTMLElement) host = leafEl;
			}
			const ownBase = host.querySelector('.rv-locator-view, .rv-locator-glancable') != null;
			host.classList.toggle('is-rv-app', surface || ownBase);
			if (!(view instanceof MarkdownView)) continue;
			const show = Boolean(file && isRvDashboardNote(record) && !isRvHubNote(record));
			if (!show || !file) {
				clearNoteHubBar(content);
				if (host !== content) clearNoteHubBar(host);
				continue;
			}
			content.classList.add('is-rv-note');
			this.markVisitPage(host, file.path);
		}
		this.syncAppBarFromActive();
	}

	/** The page of a visit: no title bar of Obsidian's, and room for the shared bar. This moves everything on it. */
	private markVisitPage(host: HTMLElement, path: string): void {
		host.classList.add('is-rv-app', 'is-rv-note');
		mountNoteHubBar(host, path, {
			noteMapLit: (path) => earthIsOn('note', this.earthFlags(), path),
			toggleMap: (path) => { void this.openMapSoon(path); },
			createNewRv: () => { void this.createNewRv(); },
			openCampaign: () => { this.openCampaignModal(); },
			openSearch: (path) => { this.openNoteFindFor(path); },
			openHub: (path) => { this.openNoteHub(path); },
		});
	}

	/** Search stays in the note. The field replaces the persistent bar, the same way hub search does. */
	private openNoteFindFor(path: string): void {
		const leaves = typeof this.app.workspace.getLeavesOfType === 'function'
			? this.app.workspace.getLeavesOfType('markdown')
			: [];
		for (const leaf of leaves) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || view.file?.path !== path) continue;
			if (!(view.containerEl instanceof HTMLElement)) continue;
			const { containerEl } = view;
			this.barPanel.open('search', containerEl, () => {
				closeNoteFind(containerEl);
				this.closeBarSearch();
			});
			const slot = openNoteFind(containerEl, this.ensureAppBar(), () => {
				this.barPanel.closed('search', containerEl);
				this.syncNav();
			});
			this.showBarSearch(slot);
		}
	}

	/**
	 * Hub tab. Opens the hub note chosen in settings, or the base. A vault
	 * without a base opens the hub note it has. With no path, a hub or a base is
	 * already on screen, so only a chosen note that is not this one opens.
	 */
	private openNoteHub(path: string): void {
		if (!path) {
			const picked = this.hubNoteFile();
			if (!picked || this.app.workspace.getActiveFile()?.path === picked.path) return;
		}
		this.openHubLink(path, DEFAULT_RETURN_HUB);
	}

	/** The hub note chosen in settings. Null when none is chosen or it is gone. */
	private hubNoteFile(): TFile | null {
		const path = this.settings.hubNotePath;
		return path ? this.app.vault.getFileByPath(path) : null;
	}

	/** For the settings line under the chosen note. */
	hubNoteState(): 'none' | 'missing' | 'no-base' | 'ok' {
		if (!this.settings.hubNotePath) return 'none';
		const file = this.hubNoteFile();
		if (!file) return 'missing';
		return this.noteHoldsBase(file) ? 'ok' : 'no-base';
	}

	/** True for a hub note, and for a note that embeds a return visits base. */
	private noteHoldsBase(file: TFile): boolean {
		if (isRvHubNote(this.noteFrontmatter(file.path))) return true;
		return (this.app.metadataCache.getFileCache(file)?.embeds ?? []).some((embed) => {
			const dest = this.app.metadataCache.getFirstLinkpathDest(embed.link.split('#')[0] ?? '', file.path);
			return dest?.extension === 'base' && this.rvBases.has(dest.path);
		});
	}

	/** A renamed or moved hub note stays chosen. A deleted one stays named, so settings can say it is gone. */
	private followHubNote(from: string, to: string): void {
		const next = movedHubNote(this.settings.hubNotePath, from, to);
		if (next == null) return;
		this.settings.hubNotePath = next;
		void this.persist();
	}

	/** Hub notes, RV notes, and a base opened on its own hide the phone navbar. */
	private activeLocatorSurface(): boolean {
		const file = this.app.workspace.getActiveFile();
		if (!file) return false;
		const cached = this.cachedFrontmatter.get(file.path);
		const data = cached ?? this.app.metadataCache.getFileCache(file)?.frontmatter;
		return isRvLocatorSurface(data as Record<string, unknown> | null | undefined);
	}

	private noteHidesStatusBar(): boolean {
		const file = this.app.workspace.getActiveFile();
		if (!file) return false;
		const data = this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!data) return false;
		const record = data as { cssclasses?: unknown; cssclass?: unknown };
		const classes = record.cssclasses ?? record.cssclass;
		const list: unknown[] = Array.isArray(classes) ? classes : typeof classes === 'string' ? classes.split(/[\s,]+/) : [];
		return list.some((item) => String(item).trim().toLowerCase() === 'rv-hide-statusbar');
	}

	private standaloneBaseOpen(): boolean {
		const leaf = this.app.workspace.getMostRecentLeaf();
		const root = leaf?.view?.containerEl;
		if (!(root instanceof HTMLElement)) return false;
		if (root.closest('.markdown-embed, .internal-embed')) return false;
		return root.querySelector('.rv-locator-view') != null;
	}

	/** Map earth, archive label, Quick Facts, and the shared Hub row. A section may be drawn again, so this runs again. */
	private decorateOpenNote(element: HTMLElement, path: string): void {
		installVisitNoteRelease(element.ownerDocument);
		this.bindMapFocusRelease(element);
		decorateMapLink(element, () => { void this.openMapSoon(path); });
		this.bindAddressMapClick(element, path);
		decorateArchiveButton(element, this.pathIsInactive(path));
		decorateNoteChrome(element, path, this.noteChromeHost());
		this.layoutOpenVisits(element, path);
		applyLiveUrgency(element, path, this.noteChromeHost(), true);
	}

	/**
	 * RV-167A. A map tap has to drop the notes caret before the click toggles
	 * the map. Otherwise the focused box scrolls into view and the first tap misses.
	 */
	private bindMapFocusRelease(element: HTMLElement): void {
		if (element.dataset.rvMapFocusRelease === '1') return;
		element.dataset.rvMapFocusRelease = '1';
		const release = (event: Event): void => {
			const target = event.target;
			if (!(target instanceof Element)) return;
			if (!target.closest('a.rv-map-button, .rv-map-button, a.rv-address-link, .rv-address-link, .rv-note-map, .rv-note-map-handle')) return;
			this.stopVisitFocus?.();
			this.stopVisitFocus = null;
			releaseVisitNoteCaret(element.ownerDocument, target);
		};
		element.addEventListener('pointerdown', release, true);
		element.addEventListener('click', release, true);
	}

	/** Address text is a link Obsidian may handle before the bubble listener. Capture it. */
	private bindAddressMapClick(element: HTMLElement, path: string): void {
		element.dataset.rvRoutePath = path;
		bindAddressDirections(element, (path) => { void this.openRoute(path); });
	}

	/**
	 * Page Preview stays off on the RV Dashboard and Glancable cards unless the
	 * setting is on. On uses core's `preview` source. A custom hover source
	 * does not open the core popover, and returning early left the hover closed.
	 */
	private suppressPagePreview(evt: MouseEvent): void {
		const target = evt.target;
		if (!(target instanceof Element)) return;
		const link = target.closest('a.internal-link, a.rv-locator-file-link');
		const inScope = link instanceof HTMLAnchorElement && !!link.closest('.rv-locator-glancable, .rv-dashboard');
		const decision = pagePreviewDecision(this.settings.dashboardPagePreview, inScope);
		if (!decision.suppress || !(link instanceof HTMLAnchorElement)) return;
		evt.stopPropagation();
		if (!decision.open) return;
		const raw = link.dataset.href || link.getAttribute('href') || '';
		const linktext = raw.replace(/\.md$/i, '').trim();
		if (!linktext) return;
		const found = this.previewParent(link);
		this.app.workspace.trigger('hover-link', {
			event: evt,
			source: 'preview',
			hoverParent: found.parent,
			targetEl: link,
			linktext,
			sourcePath: found.sourcePath,
		});
	}

	/** The markdown view when the link is in a note, otherwise the leaf that holds it. */
	private previewParent(link: Element): { parent: HoverParent; sourcePath: string } {
		const found: { leaf: WorkspaceLeaf | null; el: HTMLElement | null } = { leaf: null, el: null };
		this.app.workspace.iterateAllLeaves((leaf) => {
			const el = leaf.view?.containerEl;
			if (!el?.contains(link)) return;
			if (found.el && !found.el.contains(el)) return;
			found.el = el;
			found.leaf = leaf;
		});
		const leaf = found.leaf;
		if (leaf?.view instanceof MarkdownView) return { parent: leaf.view, sourcePath: leaf.view.file?.path ?? '' };
		if (leaf) return { parent: leaf, sourcePath: '' };
		return { parent: { hoverPopover: null }, sourcePath: '' };
	}

	private layoutOpenVisits(element: HTMLElement, path: string): void {
		if (!element.isConnected) return;
		const shown = this.pathForSurface(element) || path;
		const markdown = this.noteBodies.get(shown) ?? '';
		if (!markdown) return;
		element.dataset.rvNoteFile = shown;
		layoutVisitNotes(element, markdown, {
			newestFirst: this.settings.visitsNewestFirst,
			collapseOlder: this.settings.collapseOlderVisits,
			limit: this.settings.visibleVisitCount,
		});
	}

	/** Live Preview Older Visits reads settings at decoration time. Effects only, never the note. */
	private refreshVisitPreviewEditors(): void {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView)) continue;
			const cm = (view.editor as { cm?: EditorView }).cm;
			if (!cm) continue;
			dispatchVisitPreviewRefresh(cm);
		}
	}

	/** Badge toggles and visit-order settings repaint the note that is showing. Hidden notes wait. */
	private refreshOpenNoteChrome(): void {
		this.requestOpenNoteChrome();
	}

	/** Coalesce the navigations that land in one frame into a single paint. */
	private requestOpenNoteChrome(path?: string): void {
		if (this.unloaded) return;
		this.chromePaths.add(path ?? '*');
		if (this.chromeFrame != null) return;
		const enqueue = typeof window.requestAnimationFrame === 'function'
			? (fn: () => void) => window.requestAnimationFrame(fn)
			: (fn: () => void) => window.setTimeout(fn, 0);
		this.chromeFrame = enqueue(() => {
			this.chromeFrame = null;
			this.flushOpenNoteChrome();
		}) as number;
	}

	private flushOpenNoteChrome(): void {
		if (this.unloaded) return;
		const paths = this.chromePaths;
		this.chromePaths = new Set();
		const all = paths.has('*');
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || !view.file) continue;
			if (!all && !paths.has(view.file.path)) continue;
			const el = view.containerEl;
			if (this.arrival.holds(view.file.path)) continue;
			if (!noteSurfaceShown(el)) {
				el.dataset.rvChromeDeferred = view.file.path;
				continue;
			}
			delete el.dataset.rvChromeDeferred;
			this.decorateOpenNote(el, view.file.path);
		}
	}

	/** A note that was skipped while hidden paints once it is the one on screen. */
	private paintShownNote(): void {
		if (this.unloaded) return;
		const active = this.app.workspace.getActiveFile();
		if (!active) return;
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || view.file?.path !== active.path) continue;
			const el = view.containerEl;
			if (el.dataset.rvChromeDeferred !== active.path || !noteSurfaceShown(el)) continue;
			delete el.dataset.rvChromeDeferred;
			this.decorateOpenNote(el, active.path);
		}
	}

	private onNoteOpened(file: TFile | null): void {
		if (file && this.arrival.holds(file.path)) {
			// The hub is still the page. This runs when the visit takes its place.
			this.openedWhileHeld = file;
			this.rememberNoteText(file);
			this.primeOpenUrgency(file);
			return;
		}
		setActiveVisitNote(file?.path ?? '');
		this.applyLayoutClasses();
		this.scheduleAgeRefresh();
		this.scheduleNotesFit();
		this.maskFilenameStamps();
		// Nothing may keep a full screen map over, or under, the page that took its place.
		if (file && this.hubMapFullscreen && !this.coversHubOpen(file) && file.path !== this.fullMapNote) this.closeFullMapForNote();
		if (this.noteMapOpen && file && file.path !== this.mapFocusPath) {
			if (this.coversHubOpen(file)) {
				this.parkOpenMap();
				this.noteMapOpen = false;
				this.hubMapOpen = true;
			} else {
				this.noteMapOpen = false;
				this.hubMapOpen = false;
			}
			this.syncNoteMap();
			this.applyLayoutClasses();
			this.paintEarthStates();
			if (this.hubMapOpen && this.coversHubOpen(file)) this.settleParkedHubMap(0);
		} else if (this.noteMapOpen) {
			this.syncNoteMap();
		}
		if (file) void this.openInReadingView(file, false);
		if (file && this.pendingNewRvPath === file.path) this.armNewRvFocus(file);
		else if (file && this.pendingNewRvPath && file.path !== this.pendingNewRvPath) {
			this.pendingNewRvPath = null;
			this.armedNewRvPath = null;
			this.armedNewRvEl = null;
			this.stopVisitFocus?.();
			this.stopVisitFocus = null;
		}
		if (!file) return;
		this.rememberNoteText(file);
		this.primeOpenUrgency(file);
		this.scheduleReadingDecorate(file);
	}

	/** Reading view paints section by section, and a cached section skips the post-processor. Paint again after each of those paints. */
	private scheduleReadingDecorate(file: TFile): void {
		const path = file.path;
		const run = (): void => {
			if (this.unloaded) return;
			this.requestOpenNoteChrome(path);
			this.refreshVisitCards(path, undefined, false, true);
		};
		run();
		for (const delay of NOTES_FIT_DELAYS_MS) window.setTimeout(run, delay);
	}

	/** Counter ink follows the palette and the theme on notes that are already open. */
	private repaintOpenUrgency(): void {
		if (this.unloaded) return;
		const host = this.noteChromeHost();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || !view.file) continue;
			applyLiveUrgency(view.containerEl, view.file.path, host, true);
		}
	}

	private rememberNoteText(file: TFile): void {
		void this.app.vault.cachedRead(file).then((text) => {
			if (this.unloaded) return;
			const previous = this.noteBodies.get(file.path);
			this.noteBodies.set(file.path, text);
			if (previous === text) return;
			this.redecorateVisits(file.path);
		});
	}

	private redecorateVisits(path: string): void {
		if (this.unloaded) return;
		this.refreshVisitCards(path, undefined, false, true);
	}

	private newSections: Map<HTMLElement, string> | null = null;

	/** Fit and refresh a new section once Obsidian has placed it. Sections drawn in one turn share the timers and one layout. */
	private settleSection(path: string, element: HTMLElement): void {
		if (this.newSections) {
			this.newSections.set(element, path);
			return;
		}
		const sections = new Map([[element, path]]);
		this.newSections = sections;
		const lastDelay = NOTES_FIT_DELAYS_MS[NOTES_FIT_DELAYS_MS.length - 1] ?? 2_500;
		for (const delay of NOTES_FIT_DELAYS_MS) {
			window.setTimeout(() => {
				if (this.newSections === sections) this.newSections = null;
				if (this.unloaded) return;
				const shown = [...sections].filter(([section]) => section.isConnected);
				fitNotesBoxes(...shown.filter(([, of]) => !this.arrival.holds(of)).map(([section]) => section));
				// A visit behind the hub gets all of this once, right before it is shown. Done now as well, it would only come later.
				for (const [section, of] of shown) if (!this.arrival.holds(of)) this.refreshVisitCards(of, section, delay === lastDelay, false);
			}, delay);
		}
	}

	/**
	 * Reading view renders one markdown block at a time, and virtualization
	 * swaps those blocks back in without another post-processor pass. Refresh
	 * the live preview surface so the note box, campaign chip, and counter ink
	 * catch a paragraph that arrives later or a heading that was recycled.
	 */
	private refreshVisitCards(path: string, fallback?: HTMLElement, chrome = false, notesFallback = false): void {
		if (this.unloaded || !path) return;
		const surfaces: HTMLElement[] = [];
		if (fallback?.isConnected) surfaces.push(fallback);
		for (const surface of surfaces) this.refreshVisitSurface(path, surface, chrome, notesFallback);
	}

	/** What tells the visit a note was made with from any other Log entry. */
	private logNoteFacts(path: string): LogNoteFacts | null {
		return this.logFactsFrom(this.noteFrontmatter(path));
	}

	private logFactsFrom(data: Record<string, unknown> | null | undefined): LogNoteFacts | null {
		if (!data) return null;
		const met = readProperty(data, 'Met');
		return { met: met == null ? '' : String(met), address: readAddress(data, this.settings.addressProperty) ?? '' };
	}

	private refreshVisitSurface(path: string, surface: HTMLElement, chrome: boolean, notesFallback: boolean): void {
		const shown = this.pathForSurface(surface) || path;
		if (shown !== path) return;
		surface.dataset.rvNoteFile = shown;
		const coveredFor = (when: Date, line = -1, domIndex = 0): string | null => {
			if (!this.noteBodies.has(shown)) return null;
			const body = this.noteBodies.get(shown) ?? '';
			const newestIndex = line >= 0 ? headingNewestIndex(body, when, line) : domIndex;
			return coveredCampaignFor(body, when, newestIndex);
		};
		decorateVisitControls(
			surface,
			() => null,
			(target, evt) => this.openVisitMenu(shown, target, evt),
			coveredFor,
			this.logNoteFacts(shown),
		);
		applyLiveUrgency(surface, shown, this.noteChromeHost(), true);
		if (chrome) this.decorateOpenNote(surface, shown);
		else {
			this.layoutOpenVisits(surface, shown);
			decorateNoteChrome(surface, shown, this.noteChromeHost());
		}
		this.bindVisitSurface(surface, shown);
		void notesFallback;
	}

	/** A closed markdown view drops its note cache. The open note keeps its own. */
	private releaseClosedVisitNotes(): void {
		const open = new Set<string>();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.file) open.add(view.file.path);
		}
		releaseClosedVisitNotes(open);
	}

	/** The file this list belongs to. A hub and a base keep separate card models. */
	glanceSurfacePath(surface: HTMLElement): string {
		const markdown = surface ? this.pathForSurface(surface) : '';
		if (markdown) return markdown;
		const workspace = this.app.workspace as {
			iterateAllLeaves?: (visit: (leaf: WorkspaceLeaf) => void) => void;
			getActiveFile?: () => TFile | null;
		};
		let found = '';
		workspace.iterateAllLeaves?.((leaf) => {
			if (found) return;
			const view = leaf.view as { containerEl?: HTMLElement; file?: TFile | null };
			const root = view?.containerEl;
			if (root && typeof root.contains === 'function' && surface && root.contains(surface) && view.file?.path) {
				found = view.file.path;
			}
		});
		if (found) return found;
		return workspace.getActiveFile?.()?.path ?? '';
	}

	private pathForSurface(surface: HTMLElement): string {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.containerEl.contains(surface)) return view.file?.path ?? '';
		}
		return '';
	}

	/** Scroll and block mount. Our own card edits are ignored so this cannot loop. */
	private bindVisitSurface(start: HTMLElement, path: string): void {
		const surface = start.classList.contains('markdown-preview-view') || start.classList.contains('markdown-reading-view')
			? start
			: start.closest('.markdown-preview-view, .markdown-reading-view');
		if (!(surface instanceof HTMLElement) || this.pageWatches.has(surface)) return;
		const watch = watchVisitSurface(surface, () => {
			if (this.unloaded) return;
			const livePath = this.pathForSurface(surface) || path;
			this.refreshVisitCards(livePath, surface, false, true);
		});
		const scrolled = (): void => {
			if (!this.unloaded) watch.schedule();
		};
		surface.addEventListener('scroll', scrolled, { passive: true });
		this.pageWatches.set(surface, () => {
			surface.removeEventListener('scroll', scrolled);
			watch.stop();
		});
	}

	/** Registering these on the plugin kept every note ever opened in memory. The hub that waits keeps its own. */
	private releasePageWatches(all = false): void {
		for (const [page, stop] of [...this.pageWatches]) {
			if (!all && (page.isConnected || this.hubKeeper.holds(page))) continue;
			this.pageWatches.delete(page);
			stop();
		}
	}

	/**
	 * The stamp stays on disk. Only the leaf tab title is rewritten, and only
	 * as text. The view header is contenteditable core UI, same as the
	 * breadcrumb, the inline title, the file explorer, search, and the quick
	 * switcher. None of those are rewritten.
	 */
	private installStampMask(): void {
		this.maskFilenameStamps();
		this.registerEvent(this.app.workspace.on('layout-change', () => this.maskFilenameStamps()));
		this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.maskFilenameStamps()));
	}

	private stampPairs(): { stamped: string; display: string }[] {
		const pairs: { stamped: string; display: string }[] = [];
		const seen = new Set<string>();
		const add = (basename: string, rv: boolean): void => {
			if (!rv || !basenameHasStamp(basename) || seen.has(basename)) return;
			const display = rvDisplayTitle(basename);
			if (!display || display === basename) return;
			seen.add(basename);
			pairs.push({ stamped: basename, display });
		};
		for (const file of this.app.vault.getMarkdownFiles()) {
			const data = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
			add(file.basename, isRvDashboardNote(data));
		}
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || !view.file) continue;
			const rendered = view.containerEl.querySelector('.rv-dashboard') != null;
			add(view.file.basename, rendered || isRvDashboardNote(this.app.metadataCache.getFileCache(view.file)?.frontmatter as Record<string, unknown> | undefined));
		}
		return pairs;
	}

	private maskFilenameStamps(): void {
		if (this.maskingStamps || this.unloaded) return;
		const pairs = this.stampPairs();
		if (pairs.length === 0) return;
		this.maskingStamps = true;
		try {
			this.app.workspace.iterateAllLeaves((leaf) => {
				const view = leaf.view;
				const file = view instanceof MarkdownView ? view.file : null;
				if (!file) return;
				const pair = pairs.find((item) => item.stamped === file.basename);
				if (!pair) return;
				const tab = (leaf as WorkspaceLeaf & { tabHeaderInnerTitleEl?: HTMLElement }).tabHeaderInnerTitleEl;
				if (tab) {
					maskTitleElement(tab, [pair]);
					this.watchStampHeader(tab);
				}
			});
		} finally {
			this.maskingStamps = false;
		}
	}

	/** Re-apply after Obsidian writes the filename back. Never watches the editor or the file explorer. */
	private watchStampHeader(header: HTMLElement): void {
		if (this.pageWatches.has(header) || typeof MutationObserver === 'undefined') return;
		const observer = new MutationObserver(() => {
			if (this.maskingStamps || this.unloaded) return;
			this.maskFilenameStamps();
		});
		observer.observe(header, { subtree: true, childList: true, characterData: true });
		this.pageWatches.set(header, () => observer.disconnect());
	}

	/** Accent vars on the leaf before the preview's first paint. */
	private primeOpenUrgency(file: TFile): void {
		const host = this.noteChromeHost();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || view.file?.path !== file.path) continue;
			applyLiveUrgency(view.containerEl, file.path, host);
		}
	}

	private locationNoticeClaimed = false;

	/** One no-location or desktop-testing notice per app launch. */
	notifyLocationOnce(text: string): void {
		const message = text.trim();
		if (!message || this.locationNoticeClaimed) return;
		this.locationNoticeClaimed = true;
		new Notice(message, 4500);
	}

	/**
	 * Put preview into the open state before the leaf renders. A later mode
	 * toggle on the same file is left alone, so Live Preview stays available.
	 */
	private installReadingModeOpen(): void {
		const proto = WorkspaceLeaf.prototype;
		const openFile = proto.openFile;
		const setViewState = proto.setViewState;
		const plugin = this;
		proto.openFile = function (this: WorkspaceLeaf, file: TFile, openState?: OpenViewState) {
			const swaps = !plugin.unloaded && !plugin.leafInSidebar(this);
			const returns = swaps && plugin.hubKeeper.waits(asKept(this), file.path);
			// The bar closes a search for the next page, so the hub keeps its search first.
			if (swaps && file.path !== plugin.leafFile(this)?.path && plugin.hubCanRest(this)) plugin.hubKeeper.ready(asKept(this));
			if (swaps && plugin.noteArrivesWhole(this, file)) plugin.holdBarFor = file.path;
			else if (swaps) plugin.beginBarNav(file);
			if (swaps && plugin.coversHubOpen(file)) {
				plugin.quiesceHubWork();
				if (plugin.aimHubOpen(this)) plugin.noteDirectHubOpen();
				plugin.retainMapForHub();
				plugin.paintEarthStates();
				if (plugin.hubListAtTop) plugin.pinDirectHubScroll();
			} else if (swaps) {
				plugin.carryMapToOpenedFile(file);
				if (!plugin.hubCanRest(this)) plugin.leaveHubForNote(this);
			}
			// A hub that waits comes back in the mode it was left in.
			const result = openFile.call(this, file, returns ? openState : plugin.previewStateFor(file, openState));
			if (result instanceof Promise) {
				return result.finally(() => {
					if (plugin.holdBarFor === file.path && !plugin.arrival.holds()) {
						plugin.holdBarFor = null;
						// The bar waited for a note that never took the tab.
						if (swaps && !plugin.unloaded) plugin.syncAppBarFromActive();
					}
					if (swaps) plugin.returnHubIfStayed(this);
				});
			}
			return result;
		};
		proto.setViewState = function (this: WorkspaceLeaf, viewState: ViewState, eState?: unknown) {
			const swaps = !plugin.unloaded && !plugin.leafInSidebar(this);
			const nextPath = typeof viewState.state?.file === 'string' ? viewState.state.file : '';
			const currentPath = (this.view as { file?: { path?: string } } | undefined)?.file?.path ?? '';
			const next = swaps && nextPath && nextPath !== currentPath ? plugin.app.vault.getFileByPath(nextPath) : null;
			const leaf = asKept(this);
			const returns = next != null && plugin.hubKeeper.canReturn(leaf, nextPath, viewState.type);
			if (next && plugin.coversHubOpen(next)) {
				const direct = plugin.aimHubOpen(this);
				// Built anew, so its place comes from memory. A hub that waited still has its own.
				if (direct && !returns && !plugin.hubListAtTop && plugin.hubPlaces.has(next.path)) plugin.hubReturning = true;
				plugin.quiesceHubWork();
			}
			const rests = next != null && !returns && plugin.hubCanRest(this);
			if (next && !returns && !rests && tabSwapsFiles(viewState.type, false) && !plugin.coversHubOpen(next)) plugin.leaveHubForNote(this);
			const state = returns ? plugin.hubKeeper.asLeft(viewState)
				: plugin.previewViewState(this, rests ? stateFromHub(this, viewState) : viewState, eState);
			const open = (): Promise<void> => setViewState.call(this, state, eState);
			const whole = rests && next != null && state.state?.mode === 'preview' && plugin.noteArrivesWhole(this, next);
			plugin.arrivingPath = whole ? nextPath : '';
			const result = returns ? plugin.hubKeeper.back(leaf, open) : rests ? plugin.hubKeeper.rest(leaf, open, whole) : open();
			plugin.arrivingPath = '';
			const after = (): void => {
				if (plugin.unloaded) return;
				const view = this.view;
				if (view instanceof MarkdownView && view.file && view.getMode() === 'preview') {
					plugin.scheduleReadingDecorate(view.file);
				}
				plugin.landHistoryHubMap(this);
				if (swaps) plugin.returnHubIfStayed(this);
				if (next && !returns && plugin.coversHubOpen(next)) plugin.hubKeeper.replaced(leaf, next.path);
			};
			if (result instanceof Promise) {
				return result.then((value) => { after(); return value; }, (error: unknown) => {
					if (swaps) plugin.returnHubIfStayed(this);
					throw error;
				});
			}
			after();
			return result;
		};
		this.register(() => {
			proto.openFile = openFile;
			proto.setViewState = setViewState;
		});
	}

	/**
	 * What a hub open is for. True is a direct open, which starts the list at the
	 * top. Otherwise the card of the visit that was open is where the list lands.
	 */
	private aimHubOpen(leaf: WorkspaceLeaf): boolean {
		const leaving = (leaf.view as { file?: TFile } | undefined)?.file;
		const data = leaving instanceof TFile ? this.noteFrontmatter(leaving.path) : null;
		const choice = hubReturnChoice({
			linkOpen: this.hubLinkOpen,
			arrival: this.peekHubArrival(),
			fromNotePath: leaving instanceof TFile && isRvDashboardNote(data) && !isRvHubNote(data) ? leaving.path : null,
		});
		if (choice.listAtTop) return true;
		if (choice.arrival) this.keepHubArrival(choice.arrival);
		this.hubLinkOpen = false;
		this.hubListAtTop = false;
		return false;
	}

	/** This tab shows a hub, not a note that happens to hold a list. */
	private hubCanRest(leaf: WorkspaceLeaf): boolean {
		const file = this.leafFile(leaf);
		if (!file || !(this.coversHubOpen(file) || file.path === this.settings.hubNotePath)) return false;
		return this.hubKeeper.canRest(asKept(leaf));
	}

	/** This open goes from a hub on screen to a visit that shows in Reading view. */
	private noteArrivesWhole(leaf: WorkspaceLeaf, file: TFile): boolean {
		if (document.hidden || !this.hubCanRest(leaf) || !this.noteOpensInReading(file)) return false;
		const data = this.noteFrontmatter(file.path);
		if (!isRvDashboardNote(data) || isRvHubNote(data)) return false;
		const tab = leaf.view?.containerEl;
		return tab != null && noteSurfaceShown(tab);
	}

	/** Lay the visit out behind the hub, and change the page, the map, and the navigation in one turn. */
	private holdHubForNote(leaf: WorkspaceLeaf, note: WorkspaceLeaf['view'], leave: () => void): boolean {
		const path = this.arrivingPath;
		const tab = (leaf as unknown as KeeperLeaf).containerEl;
		if (!path || !note?.containerEl || !tab) return false;
		const { renderer } = (note as unknown as { previewMode?: { renderer?: Parameters<typeof drawRest>[0] } }).previewMode ?? {};
		// Before the note is laid out. Any later, and it would move up after it is shown.
		this.markVisitPage(note.containerEl, path);
		this.arrival.begin(path, tab, note.containerEl, {
			complete: () => rendererIsDone(renderer),
			hurry: () => { drawRest(renderer); },
			floor: () => this.mapTopOver(),
			dress: (page) => {
				if (this.unloaded) return;
				this.markVisitPage(page, path);
				this.decorateOpenNote(page, path);
				fitNotesBoxes(page);
			},
			leave,
			landed: () => { this.noteLanded(path); },
		});
		return true;
	}

	/** Where a map under the page begins. Nothing below it can be seen. */
	private mapTopOver(): number {
		const shell = this.hubMapOpen || this.noteMapOpen ? this.mapShell?.root : null;
		if (!shell?.isConnected || shell.classList.contains('is-side')) return Number.POSITIVE_INFINITY;
		const box = shell.getBoundingClientRect();
		return box.height > 0 ? box.top : Number.POSITIVE_INFINITY;
	}

	/** What waited for the visit: the navigation, the map beside it, and everything that follows an opened file. */
	private noteLanded(path: string): void {
		if (this.holdBarFor === path) this.holdBarFor = null;
		if (this.unloaded) return;
		const waited = this.openedWhileHeld;
		this.openedWhileHeld = null;
		this.syncAppBarFromActive();
		if (waited) this.onNoteOpened(waited);
		if (this.mapFocusPath === path && (this.hubMapOpen || this.noteMapOpen)) this.settleNoteMap(path, 0);
	}

	/** Set around the open that the hub waits for. */
	private arrivingPath = '';
	private openedWhileHeld: TFile | null = null;

	/** The hub's view is in the tab again. The map and the reading mode have to know before the first frame. */
	private hubIsBack(leaf: WorkspaceLeaf): void {
		const file = this.leafFile(leaf);
		if (!file) return;
		this.readingViewFor.set(leaf, file.path);
		this.retainMapForHub();
	}

	private previewStateFor(file: TFile, openState?: OpenViewState): OpenViewState | undefined {
		if (this.keepRenameMode) return openState;
		if (!this.noteOpensInReading(file)) return openState;
		return withReadingPreview(openState);
	}

	private previewViewState(leaf: WorkspaceLeaf, viewState: ViewState, eState?: unknown): ViewState {
		if (this.keepRenameMode) return viewState;
		const nextPath = typeof viewState.state?.file === 'string' ? viewState.state.file : '';
		const view = leaf.view instanceof MarkdownView ? leaf.view : null;
		const current = view?.file?.path ?? '';
		if (!navigatingToFile(current, nextPath) && !(view && current === nextPath && forcedOutOfReading(view.getMode(), viewState, eState))) return viewState;
		const file = this.app.vault.getFileByPath(nextPath);
		if (!(file instanceof TFile) || !this.noteOpensInReading(file)) return viewState;
		return withReadingPreview(viewState);
	}

	private noteOpensInReading(file: TFile): boolean {
		if (!this.settings.openRvInReadingView || TEMPLATE_FOLDER.test(file.path)) return false;
		if (this.pendingNewRvPath === file.path) return true;
		const cached = this.cachedFrontmatter.get(file.path);
		const frontmatter = cached ?? this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (isRvDashboardNote(frontmatter) || isRvHubNote(frontmatter)) return true;
		return file.path === this.settings.hubNotePath && this.noteHoldsBase(file);
	}

	/**
	 * Show an RV note in Reading view the first time a leaf displays it.
	 * `force` is for a new note whose template finished after it was opened.
	 * A leaf that already showed the note keeps the mode the user chose.
	 */
	private async openInReadingView(file: TFile, force: boolean): Promise<void> {
		if (this.unloaded) return;
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || view.file?.path !== file.path) continue;
			if (!force && !this.noteOpensInReading(file)) continue;
			const seen = this.readingViewFor.get(leaf);
			this.readingViewFor.set(leaf, file.path);
			if (!force && seen === file.path) continue;
			if (view.getMode() === 'preview') continue;
			const state = leaf.getViewState();
			const inner = state.state && typeof state.state === 'object' ? state.state : {};
			try {
				await leaf.setViewState({ ...state, state: { ...inner, mode: 'preview', source: false } });
			} catch {
				/* Leave the leaf as it is. The visit focus still runs. */
			}
		}
	}

	private scheduleAgeRefresh(): void {
		for (const delay of AGE_REFRESH_DELAYS_MS) {
			window.setTimeout(() => this.refreshOpenAges(), delay);
		}
	}

	/**
	 * One timer until the next local midnight. A mounted hub then rebuilds
	 * the snooze-day foot. Nothing here runs while the hub is opening.
	 */
	private scheduleSnoozeDayRoll(): void {
		if (this.snoozeRollTimer != null) window.clearTimeout(this.snoozeRollTimer);
		const delay = delayUntilNextLocalDay(new Date());
		this.snoozeRollTimer = window.setTimeout(() => {
			this.snoozeRollTimer = null;
			if (this.unloaded) return;
			for (const callback of this.viewRefreshers) callback();
			this.scheduleSnoozeDayRoll();
		}, delay);
	}

	/**
	 * Every visit notes box in open notes grows to its text, up to five
	 * lines, or shrinks away space left from a narrower screen.
	 */
	private scheduleNotesFit(): void {
		for (const delay of NOTES_FIT_DELAYS_MS) {
			window.setTimeout(() => {
				if (this.unloaded) return;
				for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
					if (!(leaf.view instanceof MarkdownView)) continue;
					if (!noteSurfaceShown(leaf.view.containerEl)) continue;
					fitNotesBoxes(leaf.view.containerEl);
				}
			}, delay);
		}
	}

	/** Recompute the `x days ago` labels shown in every open note. Files are not written. */
	private refreshOpenAges(): void {
		if (this.unloaded) return;
		const today = new Date();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view instanceof MarkdownView) refreshStampAgeLabels(leaf.view.containerEl, today);
		}
	}

	private recolorOpenSuggestions(): void {
		if (this.unloaded) return;
		const type = this.suggestionCalloutType();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view instanceof MarkdownView) decorateAttemptLog(leaf.view.containerEl, type);
		}
	}

	/**
	 * With Automatic color, a settled accent change recolors Return
	 * Suggestions in notes that are already open. The files stay as they are.
	 * Changing a digest setting still rewrites the stored table.
	 */
	private checkAccent(): void {
		if (this.unloaded || this.settings.suggestionColor !== 'auto') return;
		const type = this.suggestionCalloutType();
		if (!this.accentGate.observe(type)) return;
		this.accentGate.markApplied(type);
		this.digestKeyApplied = this.digestKey();
		this.recolorOpenSuggestions();
		void this.persist();
	}

	/** A note button this plugin drew. The note is the one the button sits in. */
	private runVisitButton(id: string, path: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		if (id === 'rv-log-home' || id === 'rv-log-miss') {
			void this.writeVisit(file, id === 'rv-log-home' ? 'home' : 'miss').catch((error: unknown) => {
				new Notice(this.friendlyError(error));
			});
		}
		else if (id === 'rv-log-past') this.promptPastVisit(file);
		else if (id === 'rv-log-housemate') void this.addHousemate(file);
		else if (id === 'rv-archive') this.confirmArchive(file);
	}

	/**
	 * Create Return Visits.base when no folder has one. An existing base is never
	 * written, and no hub note is created. Returns true when it wrote the file.
	 */
	async ensureReturnVisitsBase(): Promise<boolean> {
		if (this.app.metadataCache.getFirstLinkpathDest(RETURN_VISITS_BASE, '')) return false;
		if (await this.app.vault.adapter.exists(RETURN_VISITS_BASE)) return false;
		await this.app.vault.create(RETURN_VISITS_BASE, RETURN_VISITS_BASE_BODY);
		return true;
	}

	private async createBaseByCommand(): Promise<void> {
		try {
			const made = await this.ensureReturnVisitsBase();
			new Notice(made ? `Created ${RETURN_VISITS_BASE}.` : `${RETURN_VISITS_BASE} is already in this vault. Nothing was changed.`);
		} catch (error) {
			new Notice(this.friendlyError(error));
		}
	}

	/** Writes the note itself: the name, the folder, then the text. */
	private async createRvNote(draft: NewRvIdentity): Promise<TFile> {
		const now = new Date();
		const title = this.uniqueNewRvTitle(nativeRvTitle(draft, now));
		const wanted = this.settings.newRvFolder.replace(/^\/+|\/+$/g, '');
		if (wanted && !this.app.vault.getFolderByPath(wanted)) await this.app.vault.createFolder(wanted);
		const folder = wanted || this.app.fileManager.getNewFileParent('').path;
		const path = !folder || folder === '/' ? `${title}.md` : `${folder}/${title}.md`;
		return await this.app.vault.create(path, nativeRvNote(draft, now));
	}

	/** The New RV sheet, then the note. */
	async createNewRv(): Promise<void> {
		if (this.creatingNewRv) return;
		const identity = await new Promise<NewRvIdentity | null>((resolve) => {
			new NewRvIdentityModal(this.app, {
				defaultPriority: this.settings.defaultNewRvPriority,
				priorityAccent: urgencyColorsFor(this.settings.urgencyPalette, this.settings.urgencyCustomColors)[0],
				companions: this.recentCompanionNames(),
				publications: [...PUBLICATION_TITLES, ...this.settings.customPublications],
				media: [...MEDIA_TITLES, ...this.settings.customMedia],
				lessons: [...LESSONS],
				customLessons: this.settings.customLessons,
				suggestHome: (query) => this.suggestAddressHome(query),
				suggestBroad: (query) => this.suggestAddressBroad(query),
				addressCache: () => this.addressSuggestCacheMap(),
			}, (value) => resolve(value)).open();
		});
		if (!identity || this.unloaded) return;
		this.quietCreateGeocode = true;
		const verified = identity.verifiedHit;
		this.verifiedNewRvHit = verified && addressesMatchOneForOne(identity.address, verified.formattedAddress)
			? verified
			: null;
		await this.finishNewRv(identity, null);
	}

	/** Another RV at this address. Same choices as New RV. The address starts filled in. */
	async addHousemate(file: TFile): Promise<void> {
		if (this.creatingNewRv) return;
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const address = readAddress(frontmatter, this.settings.addressProperty) ?? '';
		const gender = sanitizeGender(readProperty(frontmatter, 'Gender'));
		const priority = finiteVisitCount(readProperty(frontmatter, 'Priority')) ?? this.settings.defaultNewRvPriority;
		const identity = await new Promise<NewRvIdentity | null>((resolve) => {
			new NewRvIdentityModal(this.app, {
				title: 'Add a housemate',
				intro: 'Same choices. The address starts filled in.',
				defaultPriority: this.settings.defaultNewRvPriority,
				priorityAccent: urgencyColorsFor(this.settings.urgencyPalette, this.settings.urgencyCustomColors)[0],
				companions: this.recentCompanionNames(),
				publications: [...PUBLICATION_TITLES, ...this.settings.customPublications],
				media: [...MEDIA_TITLES, ...this.settings.customMedia],
				lessons: [...LESSONS],
				customLessons: this.settings.customLessons,
				suggestHome: (query) => this.suggestAddressHome(query),
				suggestBroad: (query) => this.suggestAddressBroad(query),
				addressCache: () => this.addressSuggestCacheMap(),
				preset: {
					...(gender ? { gender } : {}),
					address,
					priority: Math.max(1, Math.min(5, Math.round(priority))),
				},
			}, (value) => resolve(value)).open();
		});
		if (!identity || this.unloaded) return;
		this.verifiedNewRvHit = null;
		await this.finishNewRv(identity, file.path);
	}

	private async suggestAddresses(query: string): Promise<readonly GeocodeHit[]> {
		if (!this.settings.geoapifyApiKey.trim()) return [];
		try {
			const bias = await this.homeProximity();
			const hits = await this.lookupAddress(query, true, () => false, bias);
			return preferHomeRegion(hits, this.settings.homeCounties);
		} catch {
			return [];
		}
	}

	/** One unbiased lookup of the first home county, reused as a soft proximity bias. */
	private async homeProximity(): Promise<GeocodeBias | null> {
		const primary = this.settings.homeCounties.map((line) => line.trim()).find((line) => line.length > 0) ?? '';
		if (!primary || !this.settings.geoapifyApiKey.trim()) return null;
		if (this.homeBiasKey === primary) return this.homeBiasPoint;
		this.homeBiasKey = primary;
		try {
			const hits = await this.lookupAddress(primary, false);
			const hit = hits[0];
			this.homeBiasPoint = hit ? { lat: hit.lat, lon: hit.lon } : null;
		} catch {
			this.homeBiasPoint = null;
		}
		return this.homeBiasPoint;
	}

	/** Create, share, digest, household, open, then look the address up. `sourcePath` is the housemate's note. */
	private async finishNewRv(draft: NewRvIdentity, sourcePath: string | null): Promise<void> {
		this.creatingNewRv = true;
		this.newRvCoverRelease?.();
		this.newRvCoverRelease = mountNewRvCover(document);
		try {
			const created = await this.createRvNote(draft);
			try {
				await this.writeNewRvShare(created, draft);
				await this.ensureReturnVisitsBase();
				await this.refreshAttemptDigest(created);
				await this.linkHousehold(sourcePath, created);
			} catch (error) {
				new Notice(error instanceof Error && error.message ? error.message : 'New RV could not finish setup.');
			}
			this.pendingNewRvPath = created.path;
			await this.activateNewRvNote(created);
			if (!sourcePath && this.settings.geoapifyApiKey.trim()) await this.geocodeCurrent();
			else this.quietCreateGeocode = false;
		} catch (error) {
			this.quietCreateGeocode = false;
			new Notice(error instanceof Error && error.message ? error.message : 'New RV could not create the note.');
		} finally {
			this.releaseNewRvCover();
			this.creatingNewRv = false;
		}
	}

	private async writeNewRvShare(file: TFile, identity: NewRvIdentity): Promise<void> {
		const share = shareFromNewRvDraft(identity);
		const years = ageYears(typeof identity.age === 'string' ? identity.age.replace(/^~/, '') : identity.age);
		if (!share && years == null) return;
		const publications = share?.publicationList ?? [];
		const media = share?.mediaList ?? [];
		const now = new Date();
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			if (share) {
				const publication = publications[0];
				const shown = media[0];
				if (publications.length === 1 && publication) assignProperty(data, 'Left Publications', publication);
				else if (publications.length > 1) assignProperty(data, 'Left Publications', publications);
				if (media.length === 1 && shown) assignProperty(data, 'Shared Media', shown);
				else if (media.length > 1) assignProperty(data, 'Shared Media', media);
				recordLoggedLessons(data, share, formatFrontmatterDateTime(now));
			}
			if (years != null) {
				assignProperty(data, 'Age', years);
				assignProperty(data, 'Age Exact', identity.ageExact === true);
			}
		});
		if (!share) return;
		await this.app.vault.process(file, (data) => {
			const info = getFrontMatterInfo(data);
			const head = data.slice(0, info.contentStart);
			let stamped = appendShareToFirstStamp(data.slice(info.contentStart), share);
			const extra = visitExtraMarkup(share).trim();
			if (extra && share.lesson.trim() && !stamped.includes('«lesson»')) {
				stamped = `${stamped.replace(/\s*$/, '')}\n${extra}\n`;
			}
			return head + refreshHomeStampAges(stamped, now);
		});
		await this.rememberShare(share);
	}

	onunload(): void {
		this.unloaded = true;
		this.savePicksNow();
		this.navSelector?.dispose();
		this.plusMenu?.destroy();
		if (this.chromeFrame != null && typeof window.cancelAnimationFrame === 'function') {
			window.cancelAnimationFrame(this.chromeFrame);
		}
		this.chromeFrame = null;
		this.chromePaths.clear();
		this.hubKeeper.drop();
		this.releasePageWatches(true);
		this.stopFieldSweep?.();
		this.stopFieldSweep = null;
		clearVisitNoteCaches();
		document.body.classList.remove('rv-hide-backlinks', 'rv-hide-note-status');
		this.stopVisitFocus?.();
		this.stopVisitFocus = null;
		this.noteMapResize?.disconnect();
		this.noteMapResize = null;
		this.releaseMapShell();
		this.releaseAppBar();
		this.applyLayoutClasses();
		this.bulkAborted = true;
	}

	openOnboarding(start: OnboardingStep = 'welcome'): void {
		if (this.wizardOpen || this.unloaded) return;
		this.wizardOpen = true;
		new OnboardingModal(this.app, this, start, () => {
			this.wizardOpen = false;
			void this.markSetupWizardSeen();
		}, () => {
			void this.ensureReturnVisitsBase().catch((error: unknown) => { new Notice(this.friendlyError(error)); });
		}).open();
	}

	/**
	 * One companion for a home visit or a new note. Empty when they skip.
	 * Callers append the plain name to Taken only and leave Met With unchanged.
	 * New writes do not create wikilinks.
	 */
	async promptCompanion(path?: string, shareBox?: { share: VisitShare }): Promise<string | false> {
		await new Promise((resolve) => window.setTimeout(resolve, COMPANION_PROMPT_DELAY_MS));
		const campaign = path && this.shouldAskCoverage(path) ? this.campaign : null;
		const note = path ? this.app.vault.getFileByPath(path) : null;
		const frontmatter = note ? this.app.metadataCache.getFileCache(note)?.frontmatter : null;
		const gender = readProperty(frontmatter, 'Gender');
		const status = note ? resolveStatus(readProperty(frontmatter, 'Status'), finiteVisitCount(readProperty(frontmatter, 'Priority'))) : null;
		const study = status === 'Study';
		const defaults = path ? await this.studyDefaults(path) : studyPrefill(null);
		const picked = await new Promise<string | null | false>((resolve) => {
			const modal = new CompanionSuggestModal(
				this.app,
				this.recentCompanionNames(),
				resolve,
				campaign ? {
					name: campaign.name,
					pronoun: coveragePronoun(gender),
					onDecision: (decision) => {
						if (path) this.coverageDecisions.set(path, decision);
					},
				} : null,
				path ? {
					...this.shareFieldOptions(study, defaults),
					onShare: (share) => {
						if (shareBox) shareBox.share = share;
					},
				} : null,
			);
			if (path) modal.buttonAccent = this.buttonAccent(path);
			modal.open();
		});
		if (picked === false) return false;
		if (typeof picked !== 'string') return '';
		const name = picked.trim();
		if (!name) return '';
		return formatStoredCompanion(name);
	}

	/** Quoted Taken / Met With wikilinks, after processFrontMatter may have flattened them. */
	stabilizeCompanionFrontmatter(markdown: string): string {
		return quoteCompanionFrontmatter(markdown);
	}

	private shareFieldOptions(
		study: boolean,
		defaults: { lesson: string; from: string; to: string },
		_forceLiterature = false,
	): ShareFieldOptions {
		return {
			publications: [...this.settings.customPublications, ...PUBLICATION_TITLES],
			media: [...this.settings.customMedia, ...MEDIA_TITLES],
			customLessons: this.settings.customLessons,
			lessons: [...LESSONS],
			showLiterature: true,
			literatureCollapsed: study,
			lessonExpanded: study,
			studyFirst: study,
			showLesson: false,
			optionalLesson: true,
			lessonPrefill: defaults,
			initial: emptyShare(),
		};
	}

	private async studyDefaults(path: string): Promise<{ lesson: string; from: string; to: string }> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return studyPrefill(null);
		try {
			return studyPrefill(newestLessonProgress(await this.app.vault.cachedRead(file)));
		} catch {
			return studyPrefill(null);
		}
	}

	private async promptLiterature(file: TFile, options?: { study?: boolean; campaign?: boolean }): Promise<VisitShare | false> {
		const study = options?.study === true;
		const defaults = await this.studyDefaults(file.path);
		const campaign = options?.campaign && campaignIsActive(this.campaign) ? this.campaign : null;
		const gender = readProperty(this.app.metadataCache.getFileCache(file)?.frontmatter, 'Gender');
		const fields = this.shareFieldOptions(study, defaults);
		if (study) {
			fields.askCompanion = true;
			fields.companions = this.recentCompanionNames();
		}
		return new Promise((resolve) => {
			const modal = new LiteraturePromptModal(
				this.app,
				fields,
				(share) => resolve(share),
				campaign ? {
					name: campaign.name,
					pronoun: coveragePronoun(gender),
					onDecision: (yes) => { this.coverageDecisions.set(file.path, yes ? 'yes' : 'no'); },
				} : null,
			);
			modal.buttonAccent = this.buttonAccent(file.path);
			modal.open();
		});
	}

	private async rememberShare(share: VisitShare): Promise<void> {
		let publications = this.settings.customPublications;
		for (const title of shareTitles(share.publications, share.publicationList)) {
			publications = rememberCustom(publications, title, PUBLICATION_TITLES);
		}
		let media = this.settings.customMedia;
		for (const title of shareTitles(share.media, share.mediaList)) {
			media = rememberCustom(media, title, MEDIA_TITLES);
		}
		const lessons = rememberCustom(
			rememberCustom(this.settings.customLessons, share.lesson, LESSONS.map((lesson) => lesson.title)),
			share.extraLesson ?? '',
			LESSONS.map((lesson) => lesson.title),
		);
		const changed = publications.length !== this.settings.customPublications.length
			|| media.length !== this.settings.customMedia.length
			|| lessons.length !== this.settings.customLessons.length;
		if (!changed) return;
		this.settings.customPublications = publications;
		this.settings.customMedia = media;
		this.settings.customLessons = lessons;
		await this.saveSettings();
	}

	/** The vault's notes without the copies in backup folders. */
	private liveNotes(): TFile[] {
		return (this.app.vault.getMarkdownFiles?.() ?? []).filter((file) => !isBackupPath(file.path));
	}

	/** The one check before the plugin changes a note the person did not pick. */
	private isReturnVisit(frontmatter: Record<string, unknown> | null | undefined): boolean {
		return isReturnVisitRecord(frontmatter, this.settings.addressProperty);
	}

	/** The same check on a note's text. Properties that cannot be read, such as half of a Sync, are not a yes. */
	private textIsReturnVisit(text: string): boolean {
		try {
			return this.isReturnVisit(frontmatterFromMarkdown(text));
		} catch {
			return false;
		}
	}

	/** False when the cache already says it is some other note. The text still decides before a write. */
	private mayBeReturnVisit(file: TFile): boolean {
		const cache = this.app.metadataCache.getFileCache(file);
		return !this.isTemplateNote(file) && (!cache || this.isReturnVisit(cache.frontmatter));
	}

	/** Rename a custom catalog entry, and that name in every return visit that stores it. */
	async renameCatalogEntry(key: 'customPublications' | 'customMedia' | 'customLessons', from: string, to: string): Promise<void> {
		const nextName = to.trim();
		const previous = from.trim();
		if (!nextName || nextName.toLowerCase() === previous.toLowerCase()) return;
		this.settings[key] = renameCustom(this.settings[key], previous, nextName);
		await this.saveSettings();
		for (const file of this.liveNotes()) {
			if (!this.mayBeReturnVisit(file)) continue;
			let markdown = '';
			try {
				markdown = await this.app.vault.read(file);
				if (!this.textIsReturnVisit(markdown)) continue;
			} catch {
				continue;
			}
			const next = renameLabelInMarkdown(markdown, previous, nextName);
			if (next !== markdown) await this.app.vault.modify(file, next);
		}
	}

	/**
	 * Hub rows from the same frontmatter cache the map and urgency use.
	 * The glancable view paints this before Bases calls `onDataUpdated`.
	 */
	hubCacheModel(): ReturnType<typeof hubGroupsFromCache> | null {
		const files = this.liveNotes().map((file) => {
			const cached = this.cachedFrontmatter.get(file.path);
			const stored = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
			const frontmatter = cached ?? (stored ? { ...stored } : null);
			const folder = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
			return {
				path: file.path,
				name: file.basename || file.name.replace(/\.md$/i, ''),
				folder,
				frontmatter,
			};
		});
		const model = hubGroupsFromCache(files, {
			returnScope: this.settings.returnScope,
			genderFilter: this.settings.genderFilter,
			campaignListFilter: this.campaignFilterNow(),
			campaignMark: (path) => this.campaignMark(path),
			addressProperty: this.settings.addressProperty,
			locationProperty: this.settings.locationProperty,
		});
		return model.groups.length > 0 ? model : null;
	}

	/** Picked over a note, and no new hub has opened since. */
	private filtersPicked = false;
	/** The open that those filters were for. Its other mode is built in the same open and keeps them too. */
	private filtersKeptFor = -1;

	/** A new hub view starts with the default filters, except for the first one after a pick over a note. */
	startHubFilters(): void {
		if (this.filtersPicked) {
			this.filtersPicked = false;
			this.filtersKeptFor = this.hubWorkEpoch;
		}
		if (this.filtersKeptFor !== this.hubWorkEpoch) this.resetHubFilters();
	}

	/** Every filter back to its default. */
	resetHubFilters(): void {
		if (this.settings.returnScope === 'active' && this.settings.genderFilter === 'all' && this.settings.campaignListFilter === 'all' && this.settings.snoozeListFilter === 'all') return;
		this.settings.returnScope = 'active';
		this.settings.genderFilter = 'all';
		this.settings.campaignListFilter = 'all';
		this.settings.snoozeListFilter = 'all';
		void this.listsFollow('filter');
	}

	private recentAddressLabels(): string[] {
		const property = this.settings.addressProperty;
		const notes = this.liveNotes().map((file) => {
			const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const record: Record<string, unknown> = {
				'Last Spoke': cacheValue(frontmatter, 'Last Spoke'),
				'Last Attempted': cacheValue(frontmatter, 'Last Attempted'),
				Met: cacheValue(frontmatter, 'Met'),
			};
			return {
				address: readAddress(frontmatter, property) ?? '',
				recentAt: companionRecency(record, file.stat.mtime),
			};
		});
		return recentAddresses(notes);
	}

	private recentCompanionNames(): string[] {
		const notes = this.liveNotes().map((file) => {
			const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const record: Record<string, unknown> = {
				'Last Spoke': cacheValue(frontmatter, 'Last Spoke'),
				'Last Attempted': cacheValue(frontmatter, 'Last Attempted'),
				Met: cacheValue(frontmatter, 'Met'),
			};
			return {
				metWith: cacheValue(frontmatter, 'Met With'),
				taken: cacheValue(frontmatter, 'Taken'),
				recentAt: companionRecency(record, file.stat.mtime),
			};
		});
		return collectRecentCompanionNames(notes);
	}

	/** One reminder per open of a return visit base while there is no API key, unless one is already up. */
	nudgeIncompleteSetup(): void {
		if (this.setupNudgeOpen || this.wizardOpen || this.unloaded) return;
		if (!shouldRemindAboutKey(this.settings.setupIncompleteNudgeDismissed, this.settings.geoapifyApiKey)) return;
		this.setupNudgeOpen = true;
		const notice = new Notice('Address lookup needs a free API key.', SETUP_NUDGE_MS);
		notice.containerEl.addClass('rv-locator-setup-nudge');
		const accent = generalModalAccent(this.settings);
		notice.containerEl.style.setProperty('--rv-modal-accent', accent);
		notice.containerEl.style.setProperty('--rv-modal-ink', urgencyInk(accent));
		const actions = notice.messageEl.createDiv({ cls: 'rv-locator-setup-nudge-actions' });
		const open = actions.createEl('button', { text: 'Show me how', cls: 'mod-cta' });
		open.addEventListener('click', () => {
			notice.hide();
			this.openOnboarding('key');
		});
		const dismiss = actions.createEl('button', { text: "Don't remind me again" });
		dismiss.addEventListener('click', () => {
			notice.hide();
			this.settings.setupIncompleteNudgeDismissed = true;
			void this.saveSettings();
		});
		window.setTimeout(() => { this.setupNudgeOpen = false; }, SETUP_NUDGE_MS);
	}

	/** First launch opens the guide. A vault that already has a key counts as set up. */
	private async startOnboarding(): Promise<void> {
		if (this.unloaded) return;
		if (shouldOpenOnboarding(this.settings.setupWizardCompleted, this.settings.geoapifyApiKey)) this.openOnboarding();
		else await this.markSetupWizardSeen();
	}

	/** Closing the guide saves this, however far it got. */
	private async markSetupWizardSeen(): Promise<void> {
		if (this.settings.setupWizardCompleted) return;
		this.settings.setupWizardCompleted = true;
		await this.saveSettings();
	}

	subscribeViewRefresh(callback: (change?: ListChange) => void): () => void {
		const safe = (change?: ListChange): void => {
			try {
				callback(change);
			} catch {
				// One view must not reject settings or turn a repaint into a Notice.
			}
		};
		this.viewRefreshers.add(safe);
		return () => {
			this.viewRefreshers.delete(safe);
		};
	}

	async saveSettings(): Promise<void> {
		this.settings = mergeSettings(this.settings);
		const digestChanged = this.digestKeyApplied !== '' && this.digestKey() !== this.digestKeyApplied;
		if (digestChanged) this.accentGate.markApplied(this.suggestionCalloutType());
		await this.persist();
		if (!this.unloaded) {
			this.plusMenu?.sync();
			this.syncNav();
		}
		this.digestKeyApplied = this.digestKey();
		this.applyLayoutClasses();
		this.refreshOpenNoteChrome();
		clearInkCache();
		clearBadgeStrokeCache();
		this.refreshVisitPreviewEditors();
		this.repaintOpenUrgency();
		window.requestAnimationFrame(() => this.repaintOpenUrgency());
		for (const callback of this.viewRefreshers) callback();
		// Pins and the card over them carry the same colors, distances, and lines.
		for (const canvas of this.mapCanvases) canvas.reloadPins?.();
		if (digestChanged) {
			this.recolorOpenSuggestions();
			await this.rewriteAllDigests();
		}
	}

	cachedAttemptBuckets(path: string): AttemptBuckets | null {
		const file = this.app.vault.getFileByPath(path);
		const cached = this.attemptBuckets.get(path);
		if (!cached) return null;
		if (file && cached.mtime !== file.stat.mtime) return null;
		return cached.buckets;
	}

	snoozeUntilFor(path: string): Date | null {
		return parseSnoozeUntil(readProperty(this.noteFrontmatter(path), URGENCY_SNOOZE_PROPERTY));
	}

	private pathIsInactive(path: string): boolean {
		const file = this.app.vault.getFileByPath(path);
		return file ? this.noteIsInactive(file) : false;
	}

	private noteIsInactive(file: TFile): boolean {
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const priority = finiteVisitCount(readProperty(frontmatter, 'Priority'));
		return resolveStatus(readProperty(frontmatter, 'Status'), priority) === 'Inactive';
	}

	/**
	 * A hub file that is already open is revealed, cards or not. Opening the
	 * link again would mount a new embed and flash the Bases toolbar.
	 */
	private openHubLink(sourcePath: string, target: string): void {
		const opened = hubOpenTarget(target, this.settings.returnHubNote, (link) => this.app.metadataCache.getFirstLinkpathDest(link, sourcePath) != null, this.hubNoteFile()?.path ?? '');
		if (opened == null) {
			new Notice(`${RETURN_VISITS_BASE} is not in this vault. Run “Create Return Visits.base” to add it.`);
			return;
		}
		this.hubArrivalPath = sourcePath;
		this.hubArrivalLinked = true;
		const dest = this.app.vault.getFileByPath(opened) ?? this.app.metadataCache.getFirstLinkpathDest(opened, sourcePath);
		if (dest?.extension === 'md' && !this.noteHoldsBase(dest)) {
			// A chosen note without the list in it. There are no cards to wait for.
			void this.app.workspace.openLinkText(opened, sourcePath);
			return;
		}
		const leaf = paintedHubLeaf(this.workspaceLeaves(), dest?.path ?? null, opened);
		if (leaf) {
			// This one was never left. It is where the person last had it.
			this.hubPlaces.delete(dest?.path ?? '');
			void this.app.workspace.revealLeaf(leaf);
			this.notifyHubArrival();
			return;
		}
		this.hubLinkOpen = true;
		this.hubListAtTop = false;
		this.retainMapForHub();
		this.paintEarthStates();
		void this.app.workspace.openLinkText(opened, sourcePath);
	}

	/** Drop a queued card fill and pin scan before the next view is created. */
	quiesceHubWork(): void {
		this.hubWorkEpoch += 1;
		this.cancelPinScanNow();
		for (const pause of this.hubQuiesceHooks) {
			try { pause(); } catch { /* A torn-down view must not block the next open. */ }
		}
	}

	/**
	 * The leaf is opening a note. Hide the list in that tab before Obsidian
	 * paints the note. A hub in any other tab stays as it is.
	 */
	leaveHubForNote(leaf: WorkspaceLeaf): void {
		const own = this.hubsIn(leaf);
		if (own.length > 0) this.quiesceHubWork();
		for (const hub of own) {
			try { hub.leave(); } catch { /* A torn-down view must not block the note. */ }
		}
		const view = leaf.view as { containerEl?: ParentNode } | undefined;
		concealHubList(view?.containerEl ?? null);
	}

	/** The open is over. A tab that still shows the hub gets its list back. */
	private returnHubIfStayed(leaf: WorkspaceLeaf): void {
		if (this.unloaded || this.arrival.holds()) return;
		for (const hub of this.hubsIn(leaf)) {
			try { hub.stayed(); } catch { /* A torn-down view has nothing to bring back. */ }
		}
	}

	private hubsIn(leaf: WorkspaceLeaf): HubLeaver[] {
		const tab = tabElement(leaf);
		return tab ? [...this.hubLeaveHooks].filter((hub) => hub.holds(tab)) : [];
	}

	private leafInSidebar(leaf: WorkspaceLeaf): boolean {
		const { leftSplit, rightSplit } = this.app.workspace;
		const root = typeof leaf.getRoot === 'function' ? leaf.getRoot() : null;
		return root != null && (root === leftSplit || root === rightSplit);
	}

	registerHubQuiesce(pause: () => void): () => void {
		this.hubQuiesceHooks.add(pause);
		return () => { this.hubQuiesceHooks.delete(pause); };
	}

	registerHubLeave(hub: HubLeaver): () => void {
		this.hubLeaveHooks.add(hub);
		return () => { this.hubLeaveHooks.delete(hub); };
	}

	cancelPinScanNow(): void {
		this.pinScanStop?.();
		this.pinScanStop = null;
	}

	/** A hub note, or a base of ours. */
	private coversHubOpen(file: TFile): boolean {
		const cached = this.cachedFrontmatter.get(file.path);
		const stored = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
		if ((file.extension ?? '').toLowerCase() === 'base' && !this.rvBases.has(file.path)) return false;
		return isHubSwapFile(file.extension, cached ?? stored ?? null);
	}

	/** Every open leaf, so a hub in a non-markdown leaf is still reused. */
	private workspaceLeaves(): WorkspaceLeaf[] {
		const leaves: WorkspaceLeaf[] = [];
		if (typeof this.app.workspace.iterateAllLeaves === 'function') {
			this.app.workspace.iterateAllLeaves((leaf) => { leaves.push(leaf); });
			if (leaves.length > 0) return leaves;
		}
		for (const type of ['markdown', 'bases', GLANCABLE_VIEW_TYPE]) {
			if (typeof this.app.workspace.getLeavesOfType === 'function') leaves.push(...this.app.workspace.getLeavesOfType(type));
		}
		return leaves;
	}

	private noteChromeHost(): NoteChromeHost {
		return {
			frontmatter: (path) => this.noteFrontmatter(path),
			settings: this.settings,
			snoozeUntil: (path) => this.snoozeUntilFor(path),
			setStatus: (path, status) => { void this.writeStatus(path, status); },
			setPriority: (path, priority) => {
				const file = this.app.vault.getFileByPath(path);
				if (file) void this.writePriority(file, priority);
			},
			openUrgency: (path, name, event) => { this.promptUrgencyMenu(path, name, event); },
			openPriority: (path, name) => { this.promptPriority(path, name); },
			openRoute: (path) => { void this.openRoute(path); },
			openHub: (path, target) => { this.openHubLink(path, target); },
			addHub: (path) => { this.promptAddHub(path); },
			removeHub: (path, label) => { void this.removeHub(path, label); },
			moveHub: (path, label) => { void this.moveHub(path, label); },
			openSlotOverride: (path) => { this.openSlotOverride(path); },
			setAddress: (path, address) => { void this.writeAddress(path, address); },
			openMap: (path) => { void this.openMapSoon(path); },
			openCompanion: (path) => { void this.attachCompanion(path); },
			campaignMark: (path) => this.campaignMark(path),
			noteTitle: (path) => {
				const file = this.app.vault.getFileByPath(path);
				return cardPersonTitle(file?.basename ?? path, true);
			},
			renameNote: (path) => { this.promptAttributes(path); },
			mapOpen: () => this.hubMapOpen,
			noteMapLit: (path) => earthIsOn('note', this.earthFlags(), path),
			ghostIcon: (path) => this.ghostIconForCard(path),
		};
	}

	private pinVisitPaint(path: string, data: Record<string, unknown>): void {
		this.visitPaint.set(path, {
			attempted: readProperty(data, 'Last Attempted'),
			spoke: readProperty(data, 'Last Spoke'),
			studied: readProperty(data, 'Last Studied'),
			met: readProperty(data, 'Met'),
			publications: readProperty(data, 'Left Publications'),
			media: readProperty(data, 'Shared Media'),
			lessons: readProperty(data, 'Lessons Studied'),
			taken: readProperty(data, 'Taken'),
			visits: readProperty(data, 'Visits'),
			successful: readProperty(data, 'Successful Visits'),
		});
		this.pinFrontmatter(path, data);
	}

	/**
	 * The write that just happened, before metadataCache catches up.
	 * Drop the last hub list so the next paint reads this head, not the stale hold.
	 */
	private pinFrontmatter(path: string, data: Record<string, unknown>): void {
		this.cachedFrontmatter.set(path, { ...data });
		this.hubKeeper.touch(path);
		clearGlanceHold();
	}

	/** Note to hub, and hub to a bases file: the painted map stays on, and the hub earth lights. */
	private retainMapForHub(): void {
		if (this.reopenHubMap()) return;
		if (!this.noteMapOpen && !this.hubMapOpen) return;
		this.parkOpenMap();
		this.hubMapOpen = true;
		this.noteMapOpen = false;
		this.applyLayoutClasses();
		// Drop the note grid before the hub lays out. The parked map is not a child of the leaf.
		this.syncNoteMap();
		this.paintEarthStates();
	}

	/**
	 * The map already lives in the shell. Opening the next view does not move it.
	 */
	parkOpenMap(): boolean {
		if (!this.hubMapOpen && !this.noteMapOpen && !this.mapShell) return false;
		const shell = this.ensureMapShell();
		this.parkedHandle = shell.handle;
		this.followMapShell();
		return shell.root.isConnected && shell.map.querySelector('.rv-map-stage') != null;
	}

	/** The earth turned the map off. The shell goes with it. */
	private dropParkedMap(): void {
		this.parkedHandle = null;
		if (this.hubMapOpen || this.noteMapOpen) return;
		this.releaseMapShell();
	}

	/** The hub view is still here. Let it claim the map it still owns. */
	private restoreParkedToHub(): void {
		this.returnParkedMap = true;
		for (const callback of this.viewRefreshers) callback();
		this.returnParkedMap = false;
	}

	wantsParkedMapBack(): boolean {
		return this.returnParkedMap;
	}

	/**
	 * History back restores the hub with setViewState, not openFile. The parked
	 * note map has to move into the hub slot.
	 */
	landHistoryHubMap(leaf: WorkspaceLeaf): void {
		if (this.unloaded) return;
		const file = this.leafFile(leaf);
		if (!(file instanceof TFile) || !this.coversHubOpen(file)) return;
		this.reopenHubMap();
		if (!this.hubMapOpen && !this.noteMapOpen) {
			// A map left behind by a close is not a map to come back to.
			this.dropParkedMap();
			return;
		}
		if (this.noteMapOpen) {
			this.parkOpenMap();
			this.noteMapOpen = false;
			this.hubMapOpen = true;
			this.syncNoteMap();
			this.applyLayoutClasses();
			this.paintEarthStates();
		}
		this.settleParkedHubMap(0);
	}

	private leafFile(leaf: WorkspaceLeaf): TFile | null {
		const view = leaf.view as { file?: TFile } | undefined;
		const file = view?.file;
		return file instanceof TFile ? file : null;
	}

	/** Point the shell at the hub spacer once that spacer has a box. */
	private settleParkedHubMap(attempt: number): void {
		if (this.unloaded || !this.hubMapOpen) return;
		const shell = this.mapShell;
		if (!shell?.map.querySelector('.rv-map-stage')) return;
		const stage = shownHubStage(document);
		const glance = stage?.closest('.rv-locator-glancable');
		const spacer = (stage instanceof HTMLElement ? stage.querySelector(':scope > .rv-map-spacer') : null)
			?? (glance instanceof HTMLElement ? glance.querySelector(':scope > .rv-map-spacer') : null);
		const box = spacer instanceof HTMLElement ? spacer.getBoundingClientRect() : null;
		if (!box || box.height < 2) {
			if (attempt < 30) requestAnimationFrame(() => this.settleParkedHubMap(attempt + 1));
			return;
		}
		this.followMapShell();
		shell.handle.invalidateSize();
	}

	/** Quick Switcher and every other direct hub open. Not a hub link, and not history back. */
	private noteDirectHubOpen(): void {
		this.hubArrivalPath = null;
		this.hubReturning = false;
		this.hubListAtTop = true;
	}

	hubOpensAtTop(): boolean {
		return this.hubListAtTop;
	}

	/** Put a direct hub open at scroll 0 once the list has a box. Returns keep their scroll. */
	private pinDirectHubScroll(): void {
		const step = (left: number): void => {
			if (!this.hubListAtTop || this.unloaded) return;
			const nodes = document.querySelectorAll('.rv-locator-scroll');
			let pinned = false;
			for (let index = 0; index < nodes.length; index += 1) {
				const node = nodes[index];
				if (!(node instanceof HTMLElement) || hostIsHidden(node)) continue;
				node.scrollTop = 0;
				if (node.clientHeight > 1) pinned = true;
			}
			if (pinned || left <= 0) this.hubListAtTop = false;
			else requestAnimationFrame(() => step(left - 1));
		};
		requestAnimationFrame(() => step(8));
	}

	/** Frontmatter lands first so a later body `changed` event cannot revive the old head. */
	private async writeVisitHeadThenBody(
		file: TFile,
		nextBody: string,
		apply: (data: Record<string, unknown>) => void,
	): Promise<void> {
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			apply(data);
			this.pinVisitPaint(file.path, data);
		});
		await this.app.vault.process(file, (data) => {
			const info = getFrontMatterInfo(data);
			return data.slice(0, info.contentStart) + nextBody;
		});
	}

	noteFrontmatter(path: string): Record<string, unknown> | null {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return null;
		const frontmatter = this.cachedFrontmatter.get(path) ?? this.app.metadataCache.getFileCache(file)?.frontmatter;
		const data: Record<string, unknown> | null = frontmatter ? { ...frontmatter } : null;
		if (this.hubOverride.has(path)) {
			const hub = this.hubOverride.get(path);
			const cached = hubLabelList(data ? readProperty(data, 'Hub') : null);
			const fresh = hubLabelList(hub);
			if (cached === fresh) this.hubOverride.delete(path);
			else if (data) data.Hub = hub;
			else return { Hub: hub };
		}
		if (this.addressOverride.has(path)) {
			const address = this.addressOverride.get(path) ?? '';
			const property = this.settings.addressProperty.trim() || 'Address';
			const cached = readProperty(data, property);
			const cachedText = typeof cached === 'string' ? cached : '';
			if (cachedText === address) this.addressOverride.delete(path);
			else if (data) data[property] = address;
		}
		const paint = this.visitPaint.get(path);
		if (paint) {
			const fields = visitPaintRecord(paint);
			const same = data != null && Object.entries(fields).every(([key, value]) => samePinned(readProperty(data, key), value));
			if (!same) {
				if (data) {
					for (const [key, value] of Object.entries(fields)) assignProperty(data, key, value);
				} else return fields;
			}
		}
		return data;
	}

	private async writeAddress(path: string, address: string): Promise<void> {
		const next = address.replace(/\r?\n/g, ' ').trim();
		if (this.addressCommit.get(path) === next) return;
		this.addressCommit.set(path, next);
		try {
			const file = this.app.vault.getFileByPath(path);
			if (!file) return;
			const property = this.settings.addressProperty.trim() || 'Address';
			const previous = readAddress(await this.freshFrontmatter(file), property) ?? '';
			if (previous === next) return;
			this.addressOverride.set(path, next);
			await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
				assignProperty(frontmatter as Record<string, unknown>, property, next);
			});
			await this.app.vault.process(file, (data) => {
				const info = getFrontMatterInfo(data);
				const stamp = formatVisitStamp(new Date());
				const line = `> - ${stamp} — address ${previous || 'blank'} → ${next || 'blank'}`;
				return data.slice(0, info.contentStart) + appendLogLine(ensureAttemptLog(data.slice(info.contentStart)), line);
			});
			if (next) void this.geocodeFile(file);
			void this.linkHousehold(null, file);
		} finally {
			if (this.addressCommit.get(path) === next) this.addressCommit.delete(path);
		}
	}

	/** One paced lookup after an address edit. The existing pacer spaces the request. */
	private async geocodeFile(file: TFile): Promise<void> {
		if (!this.settingsReady()) return;
		const address = readAddress(await this.freshFrontmatter(file), this.settings.addressProperty);
		if (!address) return;
		const cached = getCached(this.geocodeCache, address);
		if (cached) {
			await this.presentHits(file, address, cached);
			return;
		}
		try {
			const hits = await this.lookupAddress(address, false);
			await this.presentHits(file, address, hits);
		} catch (error) {
			new Notice(this.friendlyError(error));
		}
	}

	private async writeStatus(path: string, status: RvStatus): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			const priority = finiteVisitCount(readProperty(data, 'Priority')) ?? 0;
			const current = resolveStatus(readProperty(data, 'Status'), priority);
			const next = applyStatusPriority({ status: current, priority }, { status });
			assignProperty(data, 'Status', next.status);
			assignProperty(data, 'Priority', next.priority);
			this.pinFrontmatter(file.path, data);
			this.rememberHeadPin(file.path, data);
		});
		this.scheduleOpenNoteRepaint();
		for (const callback of this.viewRefreshers) callback();
	}

	private async writePriority(file: TFile, priority: number): Promise<void> {
		const requested = Math.max(0, Math.min(5, Math.round(priority)));
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			const currentPriority = finiteVisitCount(readProperty(data, 'Priority')) ?? 0;
			const current = resolveStatus(readProperty(data, 'Status'), currentPriority);
			const next = applyStatusPriority({ status: current, priority: currentPriority }, { priority: requested });
			assignProperty(data, 'Status', next.status);
			assignProperty(data, 'Priority', next.priority);
			this.pinFrontmatter(file.path, data);
			this.rememberHeadPin(file.path, data);
		});
		this.scheduleOpenNoteRepaint();
		for (const callback of this.viewRefreshers) callback();
	}

	/** Status, priority, and snooze stay put when a late cache event still has the old head. */
	private rememberHeadPin(path: string, data: Record<string, unknown>): void {
		const pinned: Record<string, unknown> = {};
		for (const key of ['Status', 'Priority'] as const) {
			const value = readProperty(data, key);
			if (value !== undefined) pinned[key] = value;
		}
		for (const key of [URGENCY_SNOOZE_PROPERTY, SNOOZE_START_PROPERTY, SNOOZE_LABEL_PROPERTY]) {
			const value = readProperty(data, key);
			pinned[key] = value == null || value === '' ? '' : value;
		}
		this.headPin.set(path, pinned);
	}

	private promptAddHub(path: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		new HubFileSuggestModal(this.app, (picked) => {
			void this.addHub(file, picked).catch((error: unknown) => new Notice(this.friendlyError(error)));
		}, generalModalAccent(this.settings)).open();
	}

	private async addHub(file: TFile, picked: TFile): Promise<void> {
		const label = picked.basename;
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			const current = readProperty(data, 'Hub');
			const list: unknown[] = [];
			if (Array.isArray(current)) {
				for (const item of current) list.push(item);
			} else if (current != null && current !== '') {
				list.push(current);
			}
			if (list.some((item) => hubLabel(item) === label)) return;
			list.push(`[[${label}]]`);
			assignProperty(data, 'Hub', list);
			this.hubOverride.set(file.path, list.slice());
		});
		this.refreshOpenNoteChrome();
		for (const callback of this.viewRefreshers) callback();
	}

	private async removeHub(path: string, label: string): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			const current = readProperty(data, 'Hub');
			const list: unknown[] = [];
			if (Array.isArray(current)) {
				for (const item of current) {
					if (hubLabel(item) !== label) list.push(item);
				}
			} else if (current != null && current !== '' && hubLabel(current) !== label) {
				list.push(current);
			}
			assignProperty(data, 'Hub', list);
			this.hubOverride.set(file.path, list.slice());
		});
		this.refreshOpenNoteChrome();
		for (const callback of this.viewRefreshers) callback();
	}

	/** Fills a missing Status and renames the Hubs label. Does not guess Gender or overwrite Study. */
	private async polishStatusAndHub(file: TFile): Promise<void> {
		if (file.extension !== 'md' || this.isTemplateNote(file)) return;
		let text = '';
		try {
			text = await this.app.vault.read(file);
		} catch {
			return;
		}
		const frontmatter = frontmatterFromMarkdown(text);
		if (!frontmatter || !isRvDashboardNote(frontmatter)) return;
		if (readProperty(frontmatter, 'Status') == null) {
			await this.app.fileManager.processFrontMatter(file, (data) => {
				const record = data as Record<string, unknown>;
				if (readProperty(record, 'Status') != null) return;
				assignProperty(record, 'Status', statusForNewNote(finiteVisitCount(readProperty(record, 'Priority'))));
			});
		}
		if (!text.includes('**Hubs:**')) return;
		await this.app.vault.process(file, (data) => data.replaceAll('**Hubs:**', '**Hub:**'));
	}

	promptUrgencySnooze(path: string, displayName: string): void {
		this.openSnoozeModal(path, displayName);
	}

	/**
	 * After a visit is on disk. Refreshes that note's digest and may ask about priority.
	 * A miss never asks. Home asks when Successful Visits hits a multiple of N.
	 */
	async noteVisitLogged(file: TFile, outcome?: VisitOutcome): Promise<void> {
		if (outcome === 'home' || outcome === 'miss') await this.consumeCoverage(file.path, outcome);
		await this.enqueueDigestRewrite(file);
		this.scheduleOpenNoteRepaint();
		await this.maybeNudgePriority(file, outcome);
		if (outcome === 'home') await this.focusVisitNotes(file, null);
	}

	/** After a new note is on disk. */
	async refreshAttemptDigest(file: TFile): Promise<void> {
		if (!(file instanceof TFile) || this.isTemplateNote(file)) return;
		await this.enqueueDigestRewrite(file);
	}

	private async readAttemptBuckets(file: TFile): Promise<AttemptBuckets> {
		const cached = this.attemptBuckets.get(file.path);
		if (cached && cached.mtime === file.stat.mtime) return cached.buckets;
		const text = await this.app.vault.cachedRead(file);
		const buckets = readAttemptLog(text).buckets;
		this.attemptBuckets.set(file.path, { mtime: file.stat.mtime, buckets });
		return buckets;
	}

	setNearbySort(sort: NearbySortPreference): void {
		const next = sanitizeNearbySort(sort);
		if (this.nearbySort.property === next.property && this.nearbySort.direction === next.direction) return;
		this.nearbySort = next;
		void this.listsFollow('sort');
	}

	setReturnScope(scope: ReturnScope): Promise<void> {
		this.settings.returnScope = sanitizeReturnScope(scope);
		return this.listsFollow('filter');
	}

	setGenderFilter(filter: GenderFilter): Promise<void> {
		this.settings.genderFilter = sanitizeGenderFilter(filter);
		return this.listsFollow('filter');
	}

	setCampaignListFilter(filter: CampaignListFilter): Promise<void> {
		this.settings.campaignListFilter = sanitizeCampaignListFilter(filter);
		return this.listsFollow('filter');
	}

	setSnoozeListFilter(filter: SnoozeListFilter): Promise<void> {
		this.settings.snoozeListFilter = sanitizeSnoozeListFilter(filter);
		return this.listsFollow('filter');
	}

	private listsTurn: { change: ListChange; done: Promise<void> } | null = null;
	private savePicks = 0;

	/**
	 * A sort or a filter was picked. In the strip, the button that was tapped is on screen first,
	 * and the lists and pins follow in the very next turn. Taps that come before that share it.
	 * Nothing waits for the disk, and the open notes do not depend on any of this.
	 */
	private listsFollow(change: ListChange): Promise<void> {
		const { kind } = this.barPanel;
		if (this.listsTurn) {
			if (change === 'filter') this.listsTurn.change = change;
			return this.listsTurn.done;
		}
		if (kind !== 'sort' && kind !== 'filter') {
			this.paintLists(change);
			return this.persist();
		}
		const turn = { change, done: Promise.resolve() };
		turn.done = new Promise<void>((resolve) => {
			afterNextPaint(window, () => {
				this.listsTurn = null;
				if (!this.unloaded) this.paintLists(turn.change);
				this.savePicksSoon();
				resolve();
			});
		});
		this.listsTurn = turn;
		return turn.done;
	}

	private paintLists(change: ListChange): void {
		if (change === 'filter') this.syncNav();
		else for (const canvas of this.mapCanvases) canvas.refresh();
		for (const callback of this.viewRefreshers) callback(change);
		if (change === 'filter') for (const canvas of this.mapCanvases) canvas.reloadPins?.();
	}

	/** One write for a run of taps. Leaving the app or the plugin writes at once. */
	private savePicksSoon(): void {
		window.clearTimeout(this.savePicks);
		this.savePicks = window.setTimeout(() => { this.savePicksNow(); }, SAVE_PICKS_MS);
	}

	private savePicksNow(): void {
		if (!this.savePicks) return;
		window.clearTimeout(this.savePicks);
		this.savePicks = 0;
		void this.persist();
	}

	mapFocusPath: string | null = null;
	mapSelectedPath: string | null = null;
	/** In-view map. Fullscreen stays on the map that was toggled. */
	hubMapFullscreen = false;
	hubMapOpen = false;
	/** Map panel mounted beside the open note. The hub icon does not set this. */
	noteMapOpen = false;
	private hubFullscreenSync: (() => void) | null = null;
	/** Hub column is narrower than the stacked-map breakpoint. Width 0 does not set this. */
	hubPaneNarrow = false;
	/** Last GPS fix reported by a hub view, for address bias. */
	liveFix: { lat: number; lon: number } | null = null;
	/** Set for one pin-order call. The map scans the vault between frames instead of inside the card paint. */
	deferMapPinScan = false;
	/** Bumped when a leaf changes file, so a fill queued by the previous hub does not run. */
	hubWorkEpoch = 0;
	private hubLeaveHooks = new Set<HubLeaver>();
	private hubQuiesceHooks = new Set<() => void>();
	private pinScanStop: (() => void) | null = null;
	private addressSuggestCache = new Map<string, GeocodeHit[]>();
	private countyPlaceCache = new Map<string, string>();
	private mapCanvases = new Set<{ refresh(): void; reloadPins?(): void; fullscreenChanged?(): void; releaseTouches?(): void; focus(path: string | null, center: boolean, source?: 'follow' | 'card'): void }>();
	/** Leaflet handle for the map node that is parked between two views. */
	private parkedHandle: { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void } | null = null;
	/** Last map this plugin mounted. The handoff reuses it instead of constructing a second one. */
	private lastMapHandle: { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void } | null = null;
	/** The view that parked the map may claim it back. A refresh during the handoff may not. */
	private returnParkedMap = false;
	/** A card tap already parked the map and will settle it. The open hook must not settle twice. */
	private noteMapHandoff = false;
	/** The hub list's place from before a full screen map hid it. */
	private hubPlace: ListPlace | null = null;
	private hubScrollers = new Set<(path: string | null) => void>();
	private hubLanders = new Set<() => void>();

	/**
	 * Earth on a note opens the map beside that note, inside the same leaf.
	 * A workspace split replaces the note on the phone (the note width goes to 0).
	 * The hub map icon only toggles the embedded map.
	 */
	hideSplitMap(): void {
		const restore = this.noteMapOpen ? this.holdReadingPlace() : this.holdHubPlace();
		this.forgetMap();
		this.applyLayoutClasses();
		this.paintEarthStates();
		this.syncNoteMap();
		for (const callback of this.viewRefreshers) callback();
		this.settleReadingPlace(restore);
	}

	/**
	 * Closed is closed, on every surface. A handoff still waiting for its note
	 * finds both flags off and stops, and nothing is left parked for the next hub.
	 */
	private forgetMap(): void {
		this.hubMapOpen = false;
		this.noteMapOpen = false;
		this.noteMapHandoff = false;
		this.returnParkedMap = false;
		this.hubMapWaits = false;
		this.dropParkedMap();
		this.setHubMapFullscreen(false);
	}

	/** The note a full screen map was open over. That note coming back to itself closes nothing. */
	private fullMapNote = '';
	/** A full screen map gave way to a note. The next hub opens with the split it had under it. */
	private hubMapWaits = false;

	/** A full screen map is a page of its own. The note that opens from it is one too: no map stays beside it. */
	private closeFullMapForNote(): void {
		this.forgetMap();
		this.hubMapWaits = true;
		this.syncNoteMap();
		this.paintEarthStates();
		for (const callback of this.viewRefreshers) callback();
	}

	private reopenHubMap(): boolean {
		if (!this.hubMapWaits || this.hubMapOpen || this.noteMapOpen) return false;
		this.hubMapWaits = false;
		this.hubMapOpen = true;
		this.applyLayoutClasses();
		this.paintEarthStates();
		return true;
	}

	private earthFlags(): EarthFlags {
		return { hubMapOpen: this.hubMapOpen, noteMapOpen: this.noteMapOpen, focusPath: this.mapFocusPath };
	}

	/** Body class and every earth update in the same turn as the flag change. */
	private paintEarthStates(): void {
		this.applyLayoutClasses();
		const flags = this.earthFlags();
		const root = document;
		root.querySelectorAll('a.rv-map-button[data-rv-path]').forEach((node) => {
			if (!(node instanceof HTMLElement)) return;
			node.classList.toggle('is-on', earthIsOn('note', flags, node.dataset.rvPath ?? ''));
		});
		root.querySelectorAll('.rv-hub-earth').forEach((node) => {
			if (!(node instanceof HTMLElement)) return;
			node.setAttribute('aria-pressed', String(earthIsOn('hub', flags)));
		});
		root.querySelectorAll('.rv-note-bar-earth').forEach((node) => {
			if (!(node instanceof HTMLElement)) return;
			node.setAttribute('aria-pressed', String(earthIsOn('note', flags, node.dataset.rvPath ?? '')));
		});
		root.querySelectorAll('.rv-card-earth.is-on').forEach((node) => node.classList.remove('is-on'));
		this.syncNav();
	}

	/**
	 * A hub card or pin opened while the hub map is on becomes that note's split map.
	 * The hub earth turns off. The note earth turns on. The pin stays centered on that RV.
	 */
	keepMapWithNote(path: string): void {
		this.askCompass();
		this.mapFocusPath = path;
		const file = this.app.vault.getFileByPath(path);
		if (!(file instanceof TFile)) return;
		this.noteMapHandoff = true;
		this.parkOpenMap();
		const active = this.app.workspace.getActiveFile();
		const opened = active?.path === path
			? Promise.resolve()
			: this.app.workspace.getLeaf(false).openFile(file, { active: true, state: { mode: 'preview', source: false } });
		void Promise.resolve(opened).then(() => {
			this.noteMapHandoff = false;
			this.settleNoteMap(path, 0);
		});
	}

	/**
	 * Quick Switcher, the file explorer, and every other open. A card tap sets
	 * `noteMapHandoff` and settles itself. An RV note keeps the painted map.
	 * Anything else may close it, and then both flags and `rv-map-open` clear.
	 */
	carryMapToOpenedFile(file: TFile): void {
		if (!this.hubMapOpen && !this.noteMapOpen) return;
		if (this.noteMapHandoff && this.mapFocusPath === file.path) return;
		if (this.coversHubOpen(file)) return;
		const cached = this.cachedFrontmatter.get(file.path);
		const stored = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
		if (isRvDashboardNote(cached ?? stored ?? null)) {
			this.mapFocusPath = file.path;
			this.parkOpenMap();
			window.requestAnimationFrame(() => this.settleNoteMap(file.path, 0));
			return;
		}
		this.forgetMap();
		this.mapFocusPath = null;
		this.syncNoteMap();
		this.applyLayoutClasses();
		this.paintEarthStates();
		for (const callback of this.viewRefreshers) callback();
	}

	/** Move the parked map into the note once that note's leaf is actually showing. */
	private settleNoteMap(path: string, attempt: number): void {
		if (this.unloaded || this.mapFocusPath !== path) {
			this.restoreParkedToHub();
			return;
		}
		// The visit is not the page yet. The map goes over to it when it is.
		if (this.arrival.holds(path)) return;
		// The map was closed while the note was still opening. It stays closed.
		if (!this.hubMapOpen && !this.noteMapOpen) return;
		if (!this.shownNoteLeaf(path) && attempt < 90) {
			window.requestAnimationFrame(() => this.settleNoteMap(path, attempt + 1));
			return;
		}
		if (this.hubMapFullscreen) {
			// The full map covered the open. The note is ready under it, so it shows in this one turn, by itself.
			this.closeFullMapForNote();
			return;
		}
		this.noteMapOpen = true;
		this.hubMapOpen = false;
		this.syncNoteMap();
		const host = this.shownNoteLeaf(path);
		const spacer = host?.querySelector(':scope > .rv-map-spacer');
		const ready = spacer instanceof HTMLElement && spacer.getBoundingClientRect().height >= 2;
		if (!ready && attempt < 90) {
			window.requestAnimationFrame(() => this.settleNoteMap(path, attempt + 1));
			return;
		}
		this.paintEarthStates();
		for (const callback of this.viewRefreshers) callback();
		this.focusMapPin(path, true);
	}

	private shownNoteLeaf(path: string): HTMLElement | null {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || view.file?.path !== path) continue;
			if (!noteSurfaceShown(view.containerEl)) continue;
			return view.containerEl;
		}
		return null;
	}

	/** Card earth on the hub. A lit earth closes the hub map. An unlit earth opens it on that RV. */
	toggleCardEarth(path: string): void {
		const lit = earthIsOn('card', this.earthFlags(), path);
		// Opening scrolls to the tapped card instead.
		const restore = lit ? this.holdHubPlace() : null;
		if (lit) {
			this.forgetMap();
		} else {
			this.askCompass();
			this.hubMapOpen = true;
			this.mapFocusPath = path;
		}
		this.paintEarthStates();
		for (const callback of this.viewRefreshers) callback();
		if (this.hubMapOpen) this.focusMapPin(path, true);
		this.settleReadingPlace(restore);
	}

	async openMapSoon(path?: string): Promise<void> {
		this.hubMapWaits = false;
		this.stopVisitFocus?.();
		this.stopVisitFocus = null;
		if (path && this.noteMapOpen && this.mapFocusPath === path) {
			const restore = this.holdReadingPlace();
			this.forgetMap();
			this.applyLayoutClasses();
			this.paintEarthStates();
			this.syncNoteMap();
			for (const callback of this.viewRefreshers) callback();
			this.refreshVisitCards(path, undefined, true);
			this.settleReadingPlace(restore);
			return;
		}
		if (path || !this.hubMapOpen) this.askCompass();
		let restore: (() => void) | null;
		if (path) {
			this.mapFocusPath = path;
			restore = this.holdReadingPlace();
			this.noteMapOpen = true;
		} else {
			restore = this.holdHubPlace();
			this.hubMapOpen = !this.hubMapOpen;
		}
		if (!path && !this.hubMapOpen) this.forgetMap();
		this.applyLayoutClasses();
		this.paintEarthStates();
		if (path || !this.noteMapOpen) this.syncNoteMap();
		for (const callback of this.viewRefreshers) callback();
		if (path && this.noteMapOpen) this.focusMapPin(path, true);
		this.settleReadingPlace(restore);
	}

	private noteMapHandle: { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void } | null = null;
	private mapSplitDirty = false;
	private mapSplitWatchers = new Set<() => void>();

	/** The size last dragged on a hub, a base, or a note. */
	mapSplitRatio(): number {
		return this.settings.mapSplitRatio;
	}

	/** Live size. The write waits until the pointer is up. */
	rememberMapSplit(next: number): void {
		const ratio = clampMapSplit(next);
		if (this.settings.mapSplitRatio === ratio) return;
		this.settings.mapSplitRatio = ratio;
		this.mapSplitDirty = true;
		for (const watch of this.mapSplitWatchers) watch();
	}

	/** Same save path as the other settings. One write for the finished drag. */
	commitMapSplit(): void {
		if (!this.mapSplitDirty) return;
		this.mapSplitDirty = false;
		void this.persist();
	}

	watchMapSplit(watch: () => void): () => void {
		this.mapSplitWatchers.add(watch);
		return () => { this.mapSplitWatchers.delete(watch); };
	}

	/** Copy the shell's one pixel onto the note grid. Do not measure the map. */
	private paintNoteMapBand(content: HTMLElement): void {
		const side = content.classList.contains('is-note-map-side');
		if (!this.mapShell) this.ensureMapShell();
		const band = this.sharedMapBand(mapPanePx(content, side));
		copyShellBand(content, band);
		const root = this.mapShellRoot();
		if (root) markShellSide(root, side);
		const spacer = content.querySelector(':scope > .rv-map-spacer');
		if (spacer instanceof HTMLElement) sizeMapSpacer(spacer, band, side);
		this.followMapShell();
	}

	private syncNoteMap(): void {
		this.syncNoteHubBar();
		const content = this.noteMapHost();
		if (!this.noteMapOpen || !content || leafHoldsHub(content)) {
			this.noteMapHandle = null;
			this.noteMapResize?.disconnect();
			this.noteMapResize = null;
			this.clearNoteMap(content);
			if (!this.hubMapOpen && !this.noteMapOpen) this.releaseMapShell();
			else this.followMapShell();
			return;
		}
		content.classList.add('is-note-map');
		this.watchNoteMapBox(content);
		const shell = this.ensureMapShell();
		const side = content.classList.contains('is-note-map-side');
		const band = this.sharedMapBand(mapPanePx(content, side));
		const spacer = ensureMapSpacer(content);
		sizeMapSpacer(spacer, band, side);
		copyShellBand(content, band);
		markShellSide(shell.root, side);
		shell.map.classList.add('rv-note-map');
		this.noteMapHandle = shell.handle;
		this.followMapShell();
		for (const delay of [0, 250]) {
			window.setTimeout(() => {
				if (this.unloaded || !this.noteMapOpen) return;
				this.noteMapHandle?.invalidateSize();
			}, delay);
		}
	}

	/** Side-by-side at the hub breakpoint and wider. Narrow leaves stack. */
	private watchNoteMapBox(content: HTMLElement): void {
		if (content == null || content.ownerDocument == null) return;
		let seen = '';
		const apply = (): void => {
			if (!content.isConnected || content.ownerDocument == null) {
				this.noteMapResize?.disconnect();
				this.noteMapResize = null;
				return;
			}
			if (!this.noteMapOpen || leafHoldsHub(content) || this.noteMapHost() !== content) {
				this.noteMapResize?.disconnect();
				this.noteMapResize = null;
				content.classList.remove('is-note-map', 'is-note-map-side');
				return;
			}
			const box = content.getBoundingClientRect();
			const width = box.width > 0 ? box.width : content.clientWidth;
			const key = `${Math.round(width)}|${this.settings.mapSplitRatio}`;
			if (key === seen && content.querySelector(':scope > .rv-map-spacer')) return;
			seen = key;
			applyNoteMapFrame(content, width);
			this.paintNoteMapBand(content);
			this.syncNoteMapStatus(content);
		};
		apply();
		this.noteMapResize?.disconnect();
		if (typeof ResizeObserver === 'undefined') {
			this.noteMapResize = null;
			return;
		}
		this.noteMapResize = new ResizeObserver(() => apply());
		this.noteMapResize.observe(content);
	}

	private armNewRvFocus(file: TFile): void {
		void this.activateNewRvNote(file);
	}

	/**
	 * Open the new note, make it the
	 * active file, then focus its visit textarea once the preview has the box.
	 */
	private async activateNewRvNote(file: TFile): Promise<void> {
		if (this.unloaded) return;
		const found = this.app.vault.getFileByPath(file.path);
		const current = found instanceof TFile ? found : file;
		// One forced Reading open. A later Live Preview switch must stick.
		this.pendingNewRvPath = null;
		let leaf = this.app.workspace.getLeavesOfType('markdown')
			.find((candidate) => candidate.view instanceof MarkdownView && candidate.view.file?.path === current.path);
		if (leaf) {
			if (this.app.workspace.getActiveFile()?.path !== current.path) {
				this.app.workspace.setActiveLeaf(leaf, { focus: true });
			}
		} else {
			const next = this.app.workspace.getLeaf('tab');
			await next.openFile(current, { active: true, state: { mode: 'preview', source: false } });
			if (next.view instanceof MarkdownView && next.view.file?.path === current.path) leaf = next;
			else {
				leaf = this.app.workspace.getLeavesOfType('markdown')
					.find((candidate) => candidate.view instanceof MarkdownView && candidate.view.file?.path === current.path);
			}
		}
		if (!leaf) {
			this.releaseNewRvCover();
			return;
		}
		await this.openInReadingView(current, true);
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		const sameWatch = this.armedNewRvPath === current.path && this.armedNewRvEl === view.containerEl && this.stopVisitFocus;
		if (!sameWatch) {
			this.stopVisitFocus?.();
			this.armedNewRvPath = current.path;
			this.armedNewRvEl = view.containerEl;
			this.stopVisitFocus = armVisitNoteFocus(view.containerEl, '', () => this.markdownRoot(current.path));
		}
		placeVisitNoteFocus(view.containerEl, '', 0);
		await waitForDashboard(view.containerEl);
		this.releaseNewRvCover();
	}

	private releaseNewRvCover(): void {
		this.newRvCoverRelease?.();
		this.newRvCoverRelease = null;
	}

	/** The note's place, read before the map class goes on or comes off. */
	private holdReadingPlace(): (() => void) | null {
		const content = this.noteMapHost();
		if (!content || leafHoldsHub(content)) return null;
		return keepNotePlace(content);
	}

	/** The hub list on screen. */
	private hubListScroller(): HTMLElement | null {
		for (const node of Array.from(document.querySelectorAll('.rv-locator-scroll'))) {
			if (!(node instanceof HTMLElement) || node.clientHeight < 2) continue;
			if (hostIsHidden(node)) continue;
			return node;
		}
		return null;
	}

	private readHubPlace(): ListPlace | null {
		const list = this.hubListScroller();
		return list ? readListPlace(list) : null;
	}

	/** The hub list's top card, read before the map opens or closes. A full screen map hides the list, so that one was read earlier. */
	private holdHubPlace(): (() => void) | null {
		if (this.hubListAtTop) return null;
		const place = this.hubMapFullscreen ? this.hubPlace : this.readHubPlace();
		if (!place) return null;
		return () => {
			const list = this.hubListScroller();
			if (list) applyListPlace(list, place);
		};
	}

	/** Put the same line back at the top, now and after the pane has its new height. */
	private settleReadingPlace(restore: (() => void) | null): void {
		if (!restore) return;
		restore();
		const win = document.defaultView;
		if (!win?.requestAnimationFrame) return;
		win.requestAnimationFrame(() => {
			restore();
			win.requestAnimationFrame(restore);
		});
	}

	/** The tab the map belongs beside. The same note can also be open in a tab that is not showing. */
	private noteMapLeafHost(): HTMLElement | null {
		const wanted = this.mapFocusPath;
		const hosts: HTMLElement[] = [];
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView)) continue;
			if (wanted && view.file?.path !== wanted) continue;
			hosts.push(view.containerEl);
		}
		return pickNoteMapHost(hosts, noteSurfaceShown);
	}

	private noteMapHost(): HTMLElement | null {
		const host = this.noteMapLeafHost();
		if (host) return host;
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		return active?.containerEl ?? null;
	}

	/** A stacked in-note map sits on the status bar. Hide that bar the way the hub does. */
	private syncNoteMapStatus(content: HTMLElement | null): void {
		const body = content?.ownerDocument.body ?? document.body;
		if (!content || !this.noteMapOpen || !content.classList.contains('is-note-map')) {
			body.classList.remove('rv-hide-note-status');
			return;
		}
		const box = content.getBoundingClientRect();
		const width = box.width > 0 ? box.width : content.clientWidth;
		const windowWidth = content.ownerDocument.defaultView?.innerWidth ?? 0;
		const stacked = width > 0 ? width < HUB_STACK_BELOW_PX : windowWidth > 0 && windowWidth < HUB_STACK_BELOW_PX;
		body.classList.toggle('rv-hide-note-status', stacked);
	}

	private clearNoteMap(content: HTMLElement | null): void {
		const hosts = content ? [content] : [];
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView) hosts.push(view.containerEl);
		}
		for (const host of hosts) {
			host.classList.remove('is-note-map', 'is-note-map-side');
			host.querySelectorAll(':scope > .rv-map-spacer, :scope > .rv-note-map, :scope > .rv-note-map-handle, :scope > .rv-map-grip').forEach((node) => node.remove());
		}
		this.mapShell?.map.classList.remove('rv-note-map');
		this.syncNoteMapStatus(null);
	}

	/** Put the note-map classes back after fullscreen leaves the leaf unmeasured. */
	keepNoteMapLayout(): void {
		if (!this.noteMapOpen) return;
		const content = this.noteMapHost();
		if (!content || leafHoldsHub(content)) return;
		const box = content.getBoundingClientRect();
		const width = box.width > 0 ? box.width : content.clientWidth;
		applyNoteMapFrame(content, width);
		this.paintNoteMapBand(content);
		this.syncNoteMapStatus(content);
	}

	hubMapIsFullscreen(): boolean {
		return this.hubMapFullscreen;
	}

	/** The in-view map only. */
	setHubMapFullscreen(on: boolean): void {
		const changed = this.hubMapFullscreen !== on;
		if (changed && on) {
			this.hubPlace = this.readHubPlace();
			this.fullMapNote = this.noteMapOpen ? this.mapFocusPath ?? '' : '';
		}
		const restore = changed && !on ? this.holdHubPlace() : null;
		this.hubMapFullscreen = on;
		this.hubFullscreenSync?.();
		if (!changed) return;
		for (const canvas of this.mapCanvases) canvas.fullscreenChanged?.();
		this.syncNav();
		this.settleReadingPlace(restore);
	}

	registerHubFullscreen(sync: () => void): () => void {
		this.hubFullscreenSync = sync;
		return () => {
			if (this.hubFullscreenSync === sync) this.hubFullscreenSync = null;
		};
	}

	notifyPin(path: string): void {
		this.mapSelectedPath = path;
		for (const scroll of this.hubScrollers) scroll(path);
		for (const canvas of this.mapCanvases) canvas.focus(path, false);
	}

	/** The split's note pane. A new tab would leave the map beside the old note. */
	openSplitNote(path: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (!(file instanceof TFile)) return;
		const host = this.noteMapHost();
		const leaf = this.app.workspace.getLeavesOfType('markdown').find((candidate) => {
			const view = candidate.view;
			return view instanceof MarkdownView && host != null && view.containerEl === host;
		});
		if (!leaf) return;
		this.mapFocusPath = path;
		this.noteMapOpen = true;
		void leaf.openFile(file, { active: true, state: { mode: 'preview', source: false } });
	}

	peekHubArrival(): string | null {
		return this.hubArrivalPath;
	}

	takeHubArrival(): string | null {
		const path = this.hubArrivalPath;
		this.hubArrivalPath = null;
		this.hubArrivalLinked = false;
		this.hubLinkOpen = false;
		this.hubReturning = false;
		return path;
	}

	hubLandingByLink(): boolean {
		return this.hubArrivalLinked;
	}

	keepHubPlace(path: string, place: ListPlace | null): void {
		if (path && place) this.hubPlaces.set(path, place);
	}

	/** Where this hub was left, while a return is on its way. A direct open starts at the top. */
	hubPlaceFor(path: string): ListPlace | null {
		return this.hubPlaces.get(path) ?? null;
	}

	/** The card to land on: the visit just left, or the top card of the list as it was. */
	hubLandingPath(hub: string): string | null {
		return this.peekHubArrival() ?? (this.hubReturning ? this.hubPlaceFor(hub)?.path || null : null);
	}

	private notifyHubArrival(): void {
		for (const land of this.hubLanders) land();
	}

	registerHubLander(land: () => void): () => void {
		this.hubLanders.add(land);
		return () => { this.hubLanders.delete(land); };
	}

	keepHubArrival(path: string): void {
		this.hubArrivalPath = path;
	}

	notifyMapCleared(): void {
		this.mapSelectedPath = null;
		for (const scroll of this.hubScrollers) scroll(null);
	}

	focusMapPin(path: string, center = true): void {
		this.mapSelectedPath = path;
		for (const canvas of this.mapCanvases) canvas.focus(path, center, 'follow');
		for (const scroll of this.hubScrollers) scroll(path);
	}

	/** Blank card body while the map is open. Centers and flashes the pin. No popup. */
	highlightMapPin(path: string): void {
		if (!this.hubMapOpen) return;
		this.askCompass();
		this.mapSelectedPath = path;
		for (const canvas of this.mapCanvases) canvas.focus(path, true, 'card');
	}

	registerHubScroller(scroll: (path: string | null) => void): () => void {
		this.hubScrollers.add(scroll);
		return () => { this.hubScrollers.delete(scroll); };
	}

	tileCacheEpoch = 0;

	clearMapCache(): void {
		clearTileIndex();
		this.tileCacheEpoch += 1;
		for (const callback of this.viewRefreshers) callback();
	}

	attachMap(canvas: { refresh(): void; reloadPins?(): void; fullscreenChanged?(): void; releaseTouches?(): void; focus(path: string | null, center: boolean, source?: 'follow' | 'card'): void }): () => void {
		this.mapCanvases.add(canvas);
		return () => { this.mapCanvases.delete(canvas); };
	}

	private mapShell: {
		root: HTMLElement;
		map: HTMLElement;
		grip: HTMLElement;
		handle: { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void };
	} | null = null;
	private shellRaf = 0;
	private shellObserver: ResizeObserver | null = null;
	private shellWatch: HTMLElement | null = null;
	private lastShellBox = '';
	private appBar: HTMLElement | null = null;
	private barRaf = 0;
	private barObserver: ResizeObserver | null = null;
	private barWatch: HTMLElement | null = null;
	private barSurfaceNow: BarSurface = 'hub';
	private barNotePath = '';
	/** Set while a file open has not landed, so a stale leaf cannot rewrite the label. */
	private holdBarFor: string | null = null;
	private barPainters = new Set<() => void>();

	private shellContainer(): HTMLElement {
		const workspace = this.app.workspace as { containerEl?: HTMLElement };
		const el = workspace.containerEl;
		if (el instanceof HTMLElement) return el;
		return document.body;
	}

	/** One map, on the workspace, until the user turns it off. */
	ensureMapShell(): {
		root: HTMLElement;
		map: HTMLElement;
		grip: HTMLElement;
		handle: { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void };
	} {
		if (this.mapShell?.root.isConnected) {
			showMapShell(this.mapShell.root);
			return this.mapShell;
		}
		const created = createMapShell(this.shellContainer());
		const handle = created.map.querySelector('.rv-map-stage') && this.lastMapHandle
			? this.lastMapHandle
			: this.mountHubMap(created.map);
		this.mapShell = { root: created.root, map: created.map, grip: created.grip, handle };
		this.bindShellGrip(created.grip);
		this.followMapShell();
		return this.mapShell;
	}

	mapShellRoot(): HTMLElement | null {
		return this.mapShell?.root ?? null;
	}

	/** The saved ratio, written once. Drag passes force. A pane of 0 does not change it. */
	sharedMapBand(panePx: number, force = false): number {
		const shell = this.mapShell?.root;
		if (!shell) return 0;
		const least = panePx * mapFloorRatio(panePx, shell.classList.contains('is-side'), MAP_SPLIT_MAX);
		return writeShellBand(shell, panePx, this.settings.mapSplitRatio, force, least);
	}

	/** Keep the shell on the spacer. A spacer without a box leaves the last rect. */
	followMapShell(): void {
		const shell = this.mapShell?.root;
		if (!shell?.isConnected || this.unloaded || shell.ownerDocument == null) return;
		showMapShell(shell);
		this.placeShellNow();
		if (this.shellRaf) return;
		const view = shell.ownerDocument?.defaultView;
		if (!view?.requestAnimationFrame) return;
		const tick = (): void => {
			this.shellRaf = 0;
			const live = this.mapShell?.root;
			if (!live?.isConnected || this.unloaded || live.ownerDocument == null || (!this.hubMapOpen && !this.noteMapOpen)) return;
			this.placeShellNow();
			if (this.hubMapOpen || this.noteMapOpen) this.shellRaf = view.requestAnimationFrame(tick);
		};
		this.shellRaf = view.requestAnimationFrame(tick);
	}

	private reseating = false;

	/**
	 * Obsidian can build a note's tab again and say nothing, because the note is
	 * the same one. The new page has no slot, so the map would stay where it was
	 * and the grip would have nothing to resize. Give the new page its slot.
	 */
	private reseatNoteMap(): boolean {
		if (this.reseating || !this.noteMapOpen) return false;
		const content = this.noteMapLeafHost();
		if (!content || !noteNeedsMapSlot(content) || leafHoldsHub(content)) return false;
		this.reseating = true;
		try {
			this.syncNoteMap();
		} finally {
			this.reseating = false;
		}
		return true;
	}

	/** Back from the background. A frame that iOS dropped would leave the map following nothing. */
	private resumeMapShell(): void {
		if (this.unloaded || document.hidden || (!this.hubMapOpen && !this.noteMapOpen)) return;
		if (this.shellRaf) window.cancelAnimationFrame(this.shellRaf);
		this.shellRaf = 0;
		this.followMapShell();
	}

	private placeShellNow(): void {
		const shell = this.mapShell?.root;
		if (!shell?.isConnected || shell.ownerDocument == null) return;
		if (this.sidebarOpen()) {
			// The keyboard of a drawer can change the page's size. Only its sideways place counts here.
			const spot = visibleMapSpacer(shell.ownerDocument)?.getBoundingClientRect();
			if (spot) shell.style.left = `${spot.left}px`;
			return;
		}
		const band = shellBandPx(shell);
		if (band >= 2) holdShellSize(shell, band, shell.classList.contains('is-side'));
		let spacer = visibleMapSpacer(shell.ownerDocument);
		if (!spacer && this.reseatNoteMap()) spacer = visibleMapSpacer(shell.ownerDocument);
		// The iPhone navigation floats over the map, so a split map runs behind it to the bottom of the screen.
		const under = this.phoneNavOn() && !this.hubMapFullscreen ? NAV_BAND_PX : 0;
		const reach = under > 0 ? shell.ownerDocument.defaultView?.innerHeight ?? 0 : 0;
		const floor = this.desktopBarFloor();
		const clear = `${Math.round(floor)}px`;
		if (shell.style.getPropertyValue('--rv-map-floor') !== clear) shell.style.setProperty('--rv-map-floor', clear);
		matchShellToSlot(shell, spacer);
		if (Platform.isPhone) writeMapRoom(shell.ownerDocument, mapRoomPx(spacer, under, shell.ownerDocument.defaultView?.innerHeight ?? 0));
		const placed = placeShellOver(shell, spacer, floor, reach);
		if (spacer) this.watchShellSpacer(spacer);
		if (!placed) return;
		writeShellUnder(shell, under);
		// A map that only moved shows the same picture. Only a new size needs a repaint.
		const box = `${shell.style.width}|${shell.style.height}|${under}`;
		if (box === this.lastShellBox) return;
		this.lastShellBox = box;
		this.mapShell?.handle.invalidateSize();
	}

	private watchShellSpacer(spacer: HTMLElement): void {
		if (typeof ResizeObserver === 'undefined' || !spacer?.isConnected || this.shellWatch === spacer) return;
		if (!this.shellObserver) {
			this.shellObserver = new ResizeObserver(() => {
				const watched = this.shellWatch;
				if (!watched?.isConnected || watched.ownerDocument == null) {
					this.shellObserver?.disconnect();
					this.shellWatch = null;
					return;
				}
				this.placeShellNow();
			});
		}
		this.shellObserver.disconnect();
		this.shellWatch = spacer;
		this.shellObserver.observe(spacer);
	}

	/** The file we are opening paints its label before the old view is detached. */
	beginBarNav(file: TFile): void {
		this.holdBarFor = file.path;
		this.syncAppBarForFile(file);
	}

	barIsHeld(): boolean {
		return this.holdBarFor != null;
	}

	barSurface(): BarSurface {
		return this.barSurfaceNow;
	}

	/** Reads each .base once, then again when it changes. Nothing is written. */
	private watchBases(): void {
		const read = async (file: unknown): Promise<void> => {
			if (!(file instanceof TFile) || file.extension !== 'base') return;
			try {
				if (!this.rvBases.note(file.path, await this.app.vault.cachedRead(file)) || this.unloaded) return;
				if (this.app.workspace.getActiveFile()?.path === file.path) this.syncAppBarForFile(file);
			} catch {
				/* A file that cannot be read keeps the answer its name gives. */
			}
		};
		for (const file of this.app.vault.getFiles()) void read(file);
		this.registerEvent(this.app.vault.on('create', (file) => { void read(file); }));
		this.registerEvent(this.app.vault.on('modify', (file) => { void read(file); }));
		this.registerEvent(this.app.vault.on('rename', (file, old) => {
			this.rvBases.forget(old);
			this.noteTexts.forget(old);
			this.followHubNote(old, file.path);
			this.hubKeeper.touch(file.path);
			void read(file);
		}));
		this.registerEvent(this.app.vault.on('delete', (file) => {
			this.hubKeeper.touch(file.path);
			this.hubKeeper.sweep();
			this.rvBases.forget(file.path);
			this.noteTexts.forget(file.path);
		}));
	}

	/** Hub, base, or note. A `.base` file is a base even when the map treats it as a hub swap. */
	private surfaceForFile(file: TFile): BarSurface | null {
		if ((file.extension ?? '').toLowerCase() === 'base') return this.rvBases.has(file.path) ? 'base' : null;
		const data = this.noteFrontmatter(file.path);
		if (isRvHubNote(data)) return 'hub';
		if (isRvDashboardNote(data)) return 'note';
		return null;
	}

	syncAppBarForFile(file: TFile): void {
		const surface = this.surfaceForFile(file);
		if (!surface) {
			this.hideAppBar();
			return;
		}
		this.syncAppBar(surface, surface === 'note' ? file.path : '');
	}

	/** Follow the active file. A null file, or a file we have not landed on, leaves the label alone. */
	syncAppBarFromActive(): void {
		if (this.arrival.holds()) return;
		const file = this.app.workspace.getActiveFile();
		if (!(file instanceof TFile)) {
			this.followAppBar();
			return;
		}
		if (this.holdBarFor && file.path !== this.holdBarFor) {
			this.followAppBar();
			return;
		}
		if (this.holdBarFor === file.path) this.holdBarFor = null;
		this.syncAppBarForFile(file);
	}

	/** One bar. Later calls update the first tab and the map light, and keep the same node. */
	syncAppBar(surface: BarSurface, notePath: string): void {
		// The last layout pass of an unload comes after the bar is gone.
		if (this.unloaded) return;
		const bar = this.ensureAppBar();
		const changed = this.barSurfaceNow !== surface || this.barNotePath !== notePath;
		this.barSurfaceNow = surface;
		this.barNotePath = notePath;
		if (changed) closeUrgencyPopovers(bar.ownerDocument);
		paintBarLead(bar, surface);
		const on = surface === 'note'
			? earthIsOn('note', this.earthFlags(), notePath)
			: earthIsOn('hub', this.earthFlags());
		paintBarEarth(bar, surface, on, notePath);
		if (changed) {
			this.barPanel.close();
			if (surface === 'note') this.closeBarSort();
			this.closeBarSearch();
		}
		this.paintBarAccent();
		this.followAppBar();
		this.syncNav();
	}

	private ensureAppBar(): HTMLElement {
		if (this.appBar?.isConnected) {
			this.appBar.classList.remove('is-away');
			return this.appBar;
		}
		const container = this.shellContainer();
		// One left by an earlier copy of the plugin still answers taps with that copy's code.
		container.querySelectorAll?.(':scope > .rv-bar-shell').forEach((node) => { node.remove(); });
		const bar = createBarShell(container);
		bar.classList.remove('is-away');
		this.appBar = bar;
		this.bindAppBar(bar);
		return bar;
	}

	private hideAppBar(): void {
		const bar = this.appBar;
		if (!bar) return;
		this.barPanel.close();
		this.closeBarSearch();
		this.closeBarSort();
		closeUrgencyPopovers(bar.ownerDocument);
		bar.classList.add('is-away');
		if (this.barRaf) {
			bar.ownerDocument.defaultView?.cancelAnimationFrame(this.barRaf);
			this.barRaf = 0;
		}
		this.syncNav();
	}

	registerBarPainter(paint: () => void): () => void {
		this.barPainters.add(paint);
		return () => { this.barPainters.delete(paint); };
	}

	/** What the strip holds: search, sort, or nothing. */
	readonly barPanel = new BarPanel();

	/** A hub view is going away. What it opened goes too. */
	dropBarPanel(owner: object): void {
		const kind = this.barPanel.heldBy(owner) ? this.barPanel.kind : null;
		if (!kind) return;
		this.barPanel.closed(kind, owner);
		if (kind === 'search') this.closeBarSearch();
		else this.closeBarSort();
	}

	private hubSortOpeners = new HubOpenerList();

	/** The hub view that is on screen right now. Resolved when Sort is tapped. */
	registerHubSortOpener(root: HTMLElement, open: () => boolean): () => void {
		return this.hubSortOpeners.register(root, open);
	}

	private hubFilterOpeners = new HubOpenerList();

	registerHubFilterOpener(root: HTMLElement, open: () => boolean): () => void {
		return this.hubFilterOpeners.register(root, open);
	}

	private openBarFilter(): void {
		if (this.barSurfaceNow !== 'note') this.hubFilterOpeners.ask(activeLeafElement(this.app.workspace, document));
	}

	private openBarSort(): void {
		if (this.barSurfaceNow === 'note') return;
		if (this.hubSortOpeners.ask(activeLeafElement(this.app.workspace, document))) return;
		for (const paint of this.barPainters) {
			try { paint(); } catch { /* same */ }
		}
	}

	/** The sorts and the filters live in the shell. The five tabs stay underneath them. */
	sortBarHost(kind: StripKind = 'sort'): HTMLElement {
		const bar = this.ensureAppBar();
		const doc = bar?.ownerDocument;
		if (!bar || !doc) return bar;
		const found = bar.querySelector(':scope > .rv-bar-sort');
		const sort = found instanceof HTMLElement ? found : doc.createElement('div');
		const arriving = !bar.classList.contains('is-sort-open');
		if (sort !== found) {
			sort.className = 'rv-bar-sort rv-app-bar';
			bar.appendChild(sort);
		}
		sort.classList.toggle('is-filter', kind === 'filter');
		sort.style.removeProperty('--rv-nav-accent');
		bar.classList.add('is-sort-open');
		if (arriving) this.springStrip(bar, kind);
		this.syncNav();
		return sort;
	}

	/** On the iPhone the strip arrives and leaves as the tray does. */
	private springStrip(bar: HTMLElement, kind: BarPanelKind): void {
		if (this.navSelector) springStripIn(bar, kind);
	}

	private fadeStrip(bar: HTMLElement): void {
		if (this.navSelector) fadeStripOut(bar);
	}

	/** The X of a strip goes back to the tray it came from. Without one, closing is all. */
	backToTray(close: () => void = () => {}): void {
		close();
		this.navSelector?.showTray();
	}

	/** `owner` is a hub view repainting itself. It cannot close a panel that another view opened. */
	closeBarSort(owner?: object): void {
		const bar = this.appBar;
		if (!bar || (owner && (this.barPanel.heldByOther('sort', owner) || this.barPanel.heldByOther('filter', owner)))) return;
		if (!bar.classList.contains('is-sort-open')) return;
		this.fadeStrip(bar);
		bar.classList.remove('is-sort-open');
		bar.querySelector(':scope > .rv-bar-sort')?.remove();
		this.syncNav();
	}

	showBarSearch(slot: HTMLElement): void {
		const bar = this.ensureAppBar();
		this.closeBarSort();
		const arriving = !bar.classList.contains('is-search-open');
		bar.classList.add('is-search-open');
		if (slot.parentElement !== bar) bar.appendChild(slot);
		if (arriving) this.springStrip(bar, 'search');
		this.syncNav();
	}

	closeBarSearch(): void {
		const bar = this.appBar;
		if (!bar) return;
		const was = bar.classList.contains('is-search-open');
		if (was) this.fadeStrip(bar);
		bar.classList.remove('is-search-open');
		bar.querySelector(':scope > .rv-locator-search-slot')?.remove();
		if (was) this.syncNav();
	}

	followAppBar(): void {
		const bar = this.appBar;
		if (!bar?.isConnected || this.unloaded || bar.classList.contains('is-away') || bar.ownerDocument == null) return;
		this.placeBarNow();
		// The phone bar is pinned by the stylesheet. Only the desktop bar has a pane to follow.
		if (this.barRaf || Platform.isMobile) return;
		const view = bar.ownerDocument?.defaultView;
		if (!view?.requestAnimationFrame) return;
		const tick = (): void => {
			this.barRaf = 0;
			if (!this.appBar?.isConnected || this.appBar.ownerDocument == null || this.unloaded || this.appBar.classList.contains('is-away')) return;
			this.placeBarNow();
			this.barRaf = view.requestAnimationFrame(tick);
		};
		this.barRaf = view.requestAnimationFrame(tick);
	}

	private placeBarNow(): void {
		const bar = this.appBar;
		if (!bar?.isConnected || bar.classList.contains('is-away') || bar.ownerDocument == null) return;
		if (Platform.isMobile) {
			pinBarToScreen(bar);
			return;
		}
		pinBarUnderHeader(bar, this.desktopBarPane());
	}

	/** Bottom of the desktop bar. 0 on a phone, or while the bar is away. */
	private desktopBarFloor(): number {
		const bar = this.appBar;
		if (Platform.isMobile || !bar?.isConnected || bar.classList.contains('is-away')) return 0;
		return bar.getBoundingClientRect().bottom;
	}

	/** The open note or base pane. The bar uses this width on desktop. */
	private desktopBarPane(): HTMLElement | null {
		const leaf = this.app.workspace.getMostRecentLeaf();
		const root = (leaf?.view as { containerEl?: HTMLElement } | undefined)?.containerEl;
		if (!(root instanceof HTMLElement)) return null;
		const content = root.querySelector('.workspace-leaf-content');
		return content instanceof HTMLElement ? content : root;
	}

	private watchBarSpacer(spacer: HTMLElement): void {
		if (typeof ResizeObserver === 'undefined' || !spacer?.isConnected || this.barWatch === spacer) return;
		if (!this.barObserver) {
			this.barObserver = new ResizeObserver(() => {
				const watched = this.barWatch;
				if (!watched?.isConnected || watched.ownerDocument == null) {
					this.barObserver?.disconnect();
					this.barWatch = null;
					return;
				}
				this.placeBarNow();
			});
		}
		this.barObserver.disconnect();
		this.barWatch = spacer;
		this.barObserver.observe(spacer);
	}

	private bindAppBar(bar: HTMLElement): void {
		if (bar.dataset.rvBound === '1') return;
		bar.dataset.rvBound = '1';
		bar.addEventListener('click', (event) => {
			const target = event.target;
			if (!(target instanceof Element) || target.closest('.rv-bar-sort, .rv-locator-search-slot')) return;
			const slot = target.closest('.rv-app-slot');
			if (!(slot instanceof HTMLElement) || !bar.contains(slot)) return;
			const id = barTabId(slot);
			if (!id) return;
			event.preventDefault();
			this.onAppTab(id);
		});
	}

	private onAppTab(id: string): void {
		const surface = this.barSurfaceNow;
		const path = this.barNotePath;
		const host: BarTabHost = {
			openHub: (note) => { this.openNoteHub(note || path); },
			openSearch: (note) => { this.openNoteFindFor(note || path); },
			openCampaign: () => { this.openCampaignModal(); },
			toggleMap: (note) => { void this.openMapSoon(surface === 'note' ? (note || path) : undefined); },
			createNew: () => { void this.createNewRv(); },
			openSort: () => { this.openBarSort(); },
			openFilter: () => { this.openBarFilter(); },
		};
		dispatchBarTab(id, surface, path, host);
	}

	/** Plugin unload. A hub, base, or note move does not call this. */
	private releaseAppBar(): void {
		const bar = this.appBar;
		if (this.barRaf) {
			bar?.ownerDocument.defaultView?.cancelAnimationFrame(this.barRaf);
			this.barRaf = 0;
		}
		this.barObserver?.disconnect();
		this.barObserver = null;
		this.barWatch = null;
		this.holdBarFor = null;
		this.barPainters.clear();
		bar?.remove();
		this.appBar = null;
		document.querySelectorAll('.rv-bar-spacer').forEach((node) => node.remove());
	}

	/** Map off. The shell and every spacer go away. */
	releaseMapShell(): void {
		const shell = this.mapShell;
		if (this.shellRaf) {
			shell?.root.ownerDocument.defaultView?.cancelAnimationFrame(this.shellRaf);
			this.shellRaf = 0;
		}
		this.shellObserver?.disconnect();
		this.shellObserver = null;
		this.shellWatch = null;
		this.lastShellBox = '';
		const handle = shell?.handle ?? null;
		this.mapShell = null;
		this.noteMapHandle = null;
		this.parkedHandle = null;
		if (handle && this.lastMapHandle === handle) this.lastMapHandle = null;
		handle?.destroy();
		destroyMapShell(shell?.root ?? null);
		removeMapSpacers(document);
	}

	private bindShellGrip(grip: HTMLElement): void {
		if (grip.dataset.rvBound === '1') return;
		grip.dataset.rvBound = '1';
		grip.addEventListener('pointerdown', (event) => {
			if (event.button !== 0) return;
			event.preventDefault();
			const startX = event.clientX;
			const startY = event.clientY;
			this.placeShellNow();
			const shell = this.mapShell?.root;
			const pane = visibleMapSpacer(grip.ownerDocument)?.parentElement;
			// With no slot there is nothing to resize, and a drag would only spoil the saved size.
			if (!shell || !pane) return;
			const side = shell.classList.contains('is-side');
			// The same measure that opens the map, so the size left here is the size it opens with.
			const span = Math.max(1, mapPanePx(pane.closest<HTMLElement>('.workspace-leaf-content') ?? pane, side));
			// From the size on screen, so the map stays under the finger from the first move.
			const start = clampMapSplit(shellBandPx(shell) / span || this.settings.mapSplitRatio);
			const floor = mapFloorRatio(span, side, MAP_SPLIT_MAX);
			const view = grip.ownerDocument.defaultView;
			let last = event;
			let frame = 0;
			const apply = (): void => {
				const delta = side ? (startX - last.clientX) / span : (startY - last.clientY) / span;
				const before = this.settings.mapSplitRatio;
				this.rememberMapSplit(Math.max(floor, start + delta));
				if (this.settings.mapSplitRatio === before) return;
				this.sharedMapBand(span, true);
				this.syncShellSlots();
			};
			trackGripDrag(grip, event, (ev) => {
				last = ev;
				if (frame) return;
				// The first move of a frame is drawn at once. More in the same frame are drawn together, before the screen is.
				apply();
				frame = view?.requestAnimationFrame?.(() => {
					frame = 0;
					apply();
				}) ?? 0;
			}, () => {
				if (frame) view?.cancelAnimationFrame?.(frame);
				frame = 0;
				apply();
				this.commitMapSplit();
			});
		});
	}

	private syncShellSlots(): void {
		const shell = this.mapShell;
		if (!shell) return;
		const band = shellBandPx(shell.root);
		const side = shell.root.classList.contains('is-side');
		const nodes = document.querySelectorAll('.rv-map-spacer, .is-note-map, .is-hub-map');
		for (let index = 0; index < nodes.length; index += 1) {
			const node = nodes[index];
			if (!(node instanceof HTMLElement)) continue;
			if (node.classList.contains('rv-map-spacer')) sizeMapSpacer(node, band, side);
			else copyShellBand(node, band);
		}
		this.followMapShell();
	}

	mountHubMap(parent: HTMLElement, scope: 'hub' | 'split' = 'hub'): { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void } {
		const handle = mountEmbeddedMap(parent, this, scope);
		const wrapped = {
			destroy: () => { handle.destroy(); },
			applyRenderedOrder: (paths: readonly string[]) => { handle.applyRenderedOrder(paths); },
			invalidateSize: () => { handle.invalidateSize(); },
		};
		this.lastMapHandle = wrapped;
		return wrapped;
	}

	claimParkedMap(_className: 'rv-hub-map' | 'rv-note-map'): HTMLElement | null {
		return this.mapShell?.map ?? null;
	}

	takeParkedHandle(): { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void } | null {
		const handle = this.parkedHandle;
		this.parkedHandle = null;
		return handle;
	}

	currentMapHandle(): { destroy(): void; applyRenderedOrder(paths: readonly string[]): void; invalidateSize(): void } | null {
		return this.lastMapHandle;
	}

	hubSort(): { property: string; direction: 'ASC' | 'DESC' } {
		return this.nearbySort;
	}

	cycleHubSort(property: string): void {
		const preset = SORT_PRESETS.find((item) => item.property === property);
		if (!preset) return;
		this.setNearbySort(nextPresetSort(this.nearbySort, preset));
	}

	sortChoices(): { property: string; label: string; active: boolean }[] {
		return SORT_PRESETS.map((preset) => {
			const active = this.nearbySort.property.toLowerCase() === preset.property.toLowerCase();
			return {
				property: preset.property,
				label: sortPresetChipLabel(preset, active ? this.nearbySort.direction : null),
				active,
			};
		});
	}

	noteLiveFix(fix: { lat: number; lon: number } | null): void {
		this.liveFix = fix;
	}

	addressSuggestCacheMap(): Map<string, GeocodeHit[]> {
		return this.addressSuggestCache;
	}

	async suggestAddressHome(query: string): Promise<SuggestFetchResult> {
		const bias = await this.suggestBias();
		const vault = this.vaultAddressHits(query);
		const counties = this.settings.homeCounties.map((line) => line.trim()).filter((line) => line.length > 0);
		if (counties.length === 0) {
			const hits = await this.autocompleteAddress(query, bias, Boolean(bias));
			return { hits: mergeHomeFirst(vault, hits), allowBroad: Boolean(bias) };
		}
		const ids = await this.countyPlaceIds(counties);
		const place = placeFilterParam(ids);
		const remote = await this.autocompleteAddress(query, bias, false, false, place, 10);
		const planned = homeCountyHits(vault, remote, counties);
		if (planned.hits.length === 0) return { hits: [], allowBroad: true, near: [] };
		return { hits: planned.hits, allowBroad: false, near: planned.near };
	}

	/** Saved Address values that contain the query, ahead of Geoapify. */
	private vaultAddressHits(query: string): GeocodeHit[] {
		const needle = query.trim().toLowerCase();
		if (needle.length < 3) return [];
		const files = this.liveNotes();
		const property = this.settings.addressProperty.trim() || 'Address';
		const cityName = 'City';
		const locationName = this.settings.locationProperty.trim() || 'Location';
		const out: GeocodeHit[] = [];
		const seen = new Set<string>();
		for (const file of files) {
			const data = this.noteFrontmatter(file.path);
			const address = readAddress(data, property);
			if (!address || !address.toLowerCase().includes(needle)) continue;
			const key = address.trim().toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			const point = latLonFromUnknown(readProperty(data, locationName));
			const county = readProperty(data, 'County');
			const city = readProperty(data, cityName);
			out.push({
				formattedAddress: address,
				lat: point?.lat ?? 0,
				lon: point?.lon ?? 0,
				county: typeof county === 'string' && county.trim() ? county.trim() : undefined,
				city: typeof city === 'string' && city.trim() ? city.trim() : undefined,
			});
		}
		return out;
	}

	private async countyPlaceIds(counties: readonly string[]): Promise<string[]> {
		const lines = counties.map((line) => line.trim()).filter((line) => line.length > 0);
		const ids = await Promise.all(lines.map(async (line) => {
			const key = countyPlaceCacheKey(line);
			if (!key) return null;
			const cached = this.countyPlaceCache.get(key);
			if (cached) return cached;
			const id = await this.lookupCountyPlaceId(line);
			if (id) this.countyPlaceCache.set(key, id);
			return id;
		}));
		return ids.filter((id): id is string => Boolean(id));
	}

	private async lookupCountyPlaceId(county: string): Promise<string | null> {
		const apiKey = this.settings.geoapifyApiKey.trim();
		const name = countyNameKey(county);
		if (!apiKey || !name) return null;
		try {
			const url = buildCountySuggestUrl(county, apiKey, this.settings.geoapifyRegion);
			const response = await fetch(url);
			if (!response.ok) return null;
			return readCountyPlaceId(await response.json(), county);
		} catch {
			return null;
		}
	}

	async suggestAddressBroad(query: string): Promise<GeocodeHit[]> {
		const bias = await this.suggestBias();
		return this.autocompleteAddress(query, bias, false);
	}

	/** Home counties, then a live GPS fix. The map center is not a home. */
	private async suggestBias(): Promise<GeocodeBias | null> {
		return await this.homeProximity() ?? this.liveFix ?? null;
	}

	/**
	 * Autocomplete only. Full geocode search stays on the 750ms pacer.
	 * The home pass adds a circle filter. A broader pass keeps the bias and drops the circle.
	 */
	private async autocompleteAddress(
		query: string,
		bias: GeocodeBias | null,
		filterCircle: boolean,
		sortHome = true,
		placeFilter: string | null = null,
		limit?: number,
	): Promise<GeocodeHit[]> {
		const apiKey = this.settings.geoapifyApiKey.trim();
		const text = query.trim();
		if (!apiKey || text.length < 3) return [];
		try {
			const url = buildAutocompleteUrl(text, apiKey, this.settings.geoapifyRegion, {
				bias,
				filterRadiusM: filterCircle && bias && !placeFilter ? ADDRESS_SUGGEST_HOME_RADIUS_M : null,
				placeFilter,
				limit,
			});
			const response = await fetch(url);
			if (!response.ok) return [];
			const body: unknown = await response.json();
			const hits = parseGeocodeBody(body);
			return sortHome ? preferHomeRegion(hits, this.settings.homeCounties) : hits;
		} catch {
			return [];
		}
	}

	registerGlancePainter(paint: (parent: HTMLElement, path: string) => boolean): () => void {
		this.glancePainters.add(paint);
		return () => { this.glancePainters.delete(paint); };
	}

	registerGlanceWidth(read: () => number): () => void {
		this.glanceWidths.add(read);
		return () => { this.glanceWidths.delete(read); };
	}

	/** Leaf width for the map popup. The list card is hidden while the map is fullscreen. */
	registerGlanceLayout(read: () => number, root?: HTMLElement | null): () => void {
		const entry = { read, root: root ?? null };
		this.glanceLayouts.add(entry);
		return () => { this.glanceLayouts.delete(entry); };
	}

	/**
	 * Full leaf width. The registered root contains the side map, so this is
	 * not the list column. A note with no base falls back to the markdown leaf.
	 */
	glanceLayoutWidth(): number {
		let fullscreen = 0;
		let best = 0;
		for (const entry of this.glanceLayouts) {
			const width = entry.read();
			if (!(width > 1)) continue;
			if (entry.root?.classList.contains('is-map-fullscreen') && width > fullscreen) fullscreen = width;
			if (width > best) best = width;
		}
		if (fullscreen > 0) return fullscreen;
		if (best > 0) return best;
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView)) continue;
			const width = view.containerEl.clientWidth;
			if (width > best) best = width;
		}
		return best;
	}

	/** Scrollbar the list scroller reserves. Zero is a real overlay measurement. */
	rememberGlanceScrollbar(px: number): void {
		const gutter = Number.isFinite(px) && px > 0 ? px : 0;
		this.glanceScrollbarPx = gutter;
		this.glanceScrollbarKnown = true;
	}

	/** Full leaf for the base popup, or the note's own leaf for the note map. */
	popupLeafPx(noteMap: boolean): number {
		if (noteMap) {
			const view = this.noteMapMarkdown();
			const width = view?.containerEl.clientWidth ?? 0;
			if (width > 1) return width;
		}
		return this.glanceLayoutWidth();
	}

	/**
	 * Scrollbar shared with the list once the list has laid out.
	 * A note map opened on its own measures that note's scroller.
	 */
	popupScrollbarPx(noteMap: boolean): number {
		if (this.glanceScrollbarKnown) return this.glanceScrollbarPx;
		if (!noteMap) return 0;
		const view = this.noteMapMarkdown();
		return view ? this.reservedScrollbarPx(view.containerEl) : 0;
	}

	private noteMapMarkdown(): MarkdownView | null {
		const host = this.noteMapHost();
		if (host) {
			for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
				const view = leaf.view;
				if (view instanceof MarkdownView && view.containerEl === host) return view;
			}
		}
		return this.app.workspace.getActiveViewOfType(MarkdownView);
	}

	/** Scrollbar on the note's own preview or source scroller. A nested box is not the leaf gutter. */
	private reservedScrollbarPx(root: HTMLElement): number {
		for (const selector of ['.markdown-preview-view', '.cm-scroller', '.view-content']) {
			const node = root.querySelector(selector);
			if (node instanceof HTMLElement && node.clientWidth > 1) return elementScrollbarGutterPx(node);
		}
		return elementScrollbarGutterPx(root);
	}

	/** Test point while desktop distance testing is on, otherwise the latest GPS fix. */
	distanceFix(): { lat: number; lon: number } | null {
		return this.currentMapFix() ?? readLocationFix() ?? this.liveFix;
	}

	rememberLiveFix(fix: { lat: number; lon: number } | null): void {
		if (this.settings.distanceTest || !fix) return;
		this.liveFix = fix;
	}

	/** Width of a mounted list card, so the map popup can match it. */
	glanceCardWidth(): number {
		let best = 0;
		for (const read of this.glanceWidths) {
			const width = read();
			if (width > best) best = width;
		}
		return best;
	}

	paintGlanceCard(parent: HTMLElement, path: string): boolean {
		for (const paint of this.glancePainters) {
			if (paint(parent, path)) return true;
		}
		return paintNoteGlanceCard(parent, path, this);
	}

	listMapPins(): MapPin[] {
		return this.pinsFromRows(this.liveNotes().map((file) => this.mapPinRow(file)));
	}

	private mapPinRow(file: TFile) {
			const frontmatter = this.noteFrontmatter(file.path) ?? undefined;
			// A hub page is never a visit, so it gets no pin.
			const point = isHubPage((name) => readProperty(frontmatter, name)) ? null : latLonFromUnknown(readProperty(frontmatter, this.settings.locationProperty));
			const priority = finiteVisitCount(readProperty(frontmatter, 'Priority')) ?? 0;
			const status = resolveStatus(readProperty(frontmatter, 'Status'), priority);
			const spoke = readProperty(frontmatter, 'Last Spoke');
			const raw = spoke instanceof Date ? spoke.toISOString() : typeof spoke === 'string' ? spoke : '';
			const days = raw ? calendarDaysSince(raw) : null;
			const lessons = lessonList(readProperty(frontmatter, 'Lessons Studied'));
			const studies = finiteVisitCount(readProperty(frontmatter, 'Studies')) ?? 0;
			const successful = finiteVisitCount(readProperty(frontmatter, 'Successful Visits'));
			const visits = finiteVisitCount(readProperty(frontmatter, 'Visits'));
			const cityName = 'City';
			const city = readProperty(frontmatter, cityName);
			const cityText = typeof city === 'string' ? city : '';
			const attemptedDays = propertyDays(readProperty(frontmatter, 'Last Attempted'));
			const metDays = propertyDays(readProperty(frontmatter, 'Met'));
			const avoid = currentReturnBucket({
				buckets: this.cachedAttemptBuckets(file.path) ?? {},
				grid: this.settings.availabilityGrid,
				thresholds: this.digestThresholds(),
				overrides: this.slotOverridesFor(file),
			}) === 'Avoid';
			return {
				path: file.path,
				name: cardPersonTitle(file.basename, false),
				lat: point?.lat ?? Number.NaN,
				lon: point?.lon ?? Number.NaN,
				priority,
				days,
				inactive: status === 'Inactive',
				avoid,
				spokeDays: days,
				attemptedDays,
				metDays,
				city: cityText,
				gender: sanitizeGender(readProperty(frontmatter, 'Gender')),
				status,
				snoozed: this.snoozeActiveFor(file.path),
				snoozeEndMs: this.snoozeActiveFor(file.path) ? this.snoozeUntilFor(file.path)?.getTime() ?? null : null,
				card: {
					address: readAddress(frontmatter, this.settings.addressProperty) ?? '',
					city: cityText,
					study: status === 'Study',
					spoke: days == null ? '' : formatGlanceableCounter(days),
					attempted: counterText(readProperty(frontmatter, 'Last Attempted')),
					studied: counterText(readProperty(frontmatter, 'Last Studied')),
					met: counterText(readProperty(frontmatter, 'Met')),
					metWith: textProperty(readProperty(frontmatter, 'Met With')),
					visits: `${successful ?? '—'}/${visits ?? '—'}`,
					studyRatio: formatStudyFraction(lessons.length, studies, this.settings.studyRatio).ratio,
					literature: textProperty(readProperty(frontmatter, 'Left Publications')),
					media: textProperty(readProperty(frontmatter, 'Shared Media')),
					lessons,
					driveDates: driveDateRows(frontmatter),
				},
			};
	}

	private pinsFromRows(rows: ReturnType<RVLocatorPlugin['mapPinRow']>[]): MapPin[] {
		const colors = urgencyColorsFor(this.settings.urgencyPalette, this.settings.urgencyCustomColors);
		const look = pinLookForHub(this.nearbySort.property, this.settings.returnScope, this.settings.genderFilter);
		const ordered = orderByHubSort(rows, this.nearbySort, this.currentMapFix() ?? this.liveFix, this.settings.urgencyThresholdDays);
		const heats = shadeHeats(heatModeForSort(this.nearbySort.property), ordered);
		return buildMapPins(
			ordered.map((row, index) => ({ ...row, shadeHeat: heats[index] ?? 0 })),
			FRESH_VISIT_DAYS,
			this.settings.urgencyThresholdDays,
			colors,
			look,
			look === 'status' && this.settings.returnScope === 'archive',
		);
	}

	/**
	 * Hub open paints the cards, then walks the vault a slice at a time.
	 * A tap between slices is delivered. The pin layer stays up until the scan finishes.
	 */
	scanMapPins(done: (pins: MapPin[]) => void): () => void {
		const files = this.liveNotes();
		const rows: ReturnType<RVLocatorPlugin['mapPinRow']>[] = [];
		let index = 0;
		let dead = false;
		const view = typeof window === 'undefined' ? null : window;
		const stop = (): void => {
			dead = true;
			if (this.pinScanStop === stop) this.pinScanStop = null;
		};
		this.pinScanStop?.();
		this.pinScanStop = stop;
		const schedule = (fn: () => void): void => {
			if (dead) return;
			if (view && typeof view.requestAnimationFrame === 'function') view.requestAnimationFrame(fn);
			else if (view) view.setTimeout(fn, 0);
			else fn();
		};
		const step = (): void => {
			if (dead) return;
			const started = typeof performance === 'undefined' ? 0 : performance.now();
			const start = index;
			while (index < files.length) {
				const file = files[index];
				index += 1;
				if (file) rows.push(this.mapPinRow(file));
				const count = index - start;
				const slow = count >= 1 && typeof performance !== 'undefined' && performance.now() - started > 8;
				if (index < files.length && (count >= 12 || slow)) {
					schedule(step);
					return;
				}
			}
			if (this.pinScanStop === stop) this.pinScanStop = null;
			done(this.pinsFromRows(rows));
		};
		schedule(step);
		return stop;
	}

	/** The card paint set this. One call consumes it so a later map move still scans immediately. */
	takeDeferredPinScan(): boolean {
		const on = this.deferMapPinScan;
		this.deferMapPinScan = false;
		return on;
	}

	openMapNote(path: string): void {
		// A full screen map opened from a note has no list behind it. Its card opens in the same tab too.
		if (this.hubMapOpen || (this.noteMapOpen && this.hubMapFullscreen)) {
			this.keepMapWithNote(path);
			return;
		}
		void this.app.workspace.openLinkText(path, path, true);
	}

	currentMapFix(): { lat: number; lon: number } | null {
		if (this.settings.distanceTest) {
			return validLatLon(this.settings.testLatitude, this.settings.testLongitude);
		}
		return null;
	}

	/** Directions from the chosen provider. The stored Map Link property is not read or rewritten. */
	async openRoute(path: string): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		const frontmatter = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
		const address = readAddress(frontmatter, this.settings.addressProperty) ?? '';
		const cityName = 'City';
		const city = readProperty(frontmatter, cityName);
		const cityText = typeof city === 'string' ? city : '';
		if (!address.trim()) {
			new Notice('This note has no address to open directions.');
			return;
		}
		const url = directionsUrl(this.settings.routeProvider, {
			address,
			city: cityText,
		});
		openExternalUrl(url);
	}

	openCampaignModal(): void {
		const onNote = this.barSurfaceNow === 'note' && Boolean(this.barNotePath);
		new CampaignModal(this.app, this.campaign, (next) => {
			this.campaign = next ? sanitizeCampaign({ ...next, covered: next.covered }) : null;
			void this.persist().then(() => {
				for (const callback of this.viewRefreshers) callback();
				// The dock names the campaign.
				this.syncNav();
			});
		}, onNote ? this.buttonAccent(this.barNotePath) : generalModalAccent(this.settings), onNote ? 'rv' : 'general').open();
	}

	campaignOn(): boolean {
		return campaignIsActive(this.campaign);
	}

	/** With no campaign on, nobody is covered or uncovered. The filter would empty the list, so it does nothing. */
	campaignFilterNow(): CampaignListFilter {
		return this.campaignOn() ? this.settings.campaignListFilter : 'all';
	}

	/** `covered` or `open` while a campaign is active. Null when there is no active campaign. */
	campaignMark(path: string): 'covered' | 'open' | null {
		if (!campaignIsActive(this.campaign)) return null;
		return isCovered(this.campaign, path) ? 'covered' : 'open';
	}

	/** Label for the daypart override that is in effect right now. Null when this moment is not overridden. */
	cardOverrideLabel(path: string): string | null {
		if (!this.settings.showCardReturnStatus) return null;
		const file = this.app.vault.getFileByPath(path);
		if (!file) return null;
		const now = new Date();
		const hit = this.slotOverridesFor(file).find((item) => item.weekday === now.getDay() && item.daypart === daypartAt(now));
		if (!hit) return null;
		const reason = (hit.reason ?? '').trim();
		return reason || (hit.bucket === 'avoid' ? 'Avoid' : 'Try');
	}

	/** Open the note and flash the visit that falls on this date. */
	jumpCardDate(path: string, raw: string): void {
		const when = parseDriveInstant(raw) ?? stampDateTime(raw);
		if (!when) return;
		void this.openNoteDay(path, when);
	}

	/** Open the note and scroll to the Attempt Log, expanded the way Obsidian opens a callout. */
	openAttemptLog(path: string): void {
		void this.openNoteThen(path, (root) => { revealAttemptLogWhenReady(root); }, 0);
	}

	private async openNoteDay(path: string, when: Date): Promise<void> {
		await this.openNoteThen(path, (root) => { jumpToDayInRoot(root, when); });
	}

	private async openNoteThen(path: string, after: (root: HTMLElement) => void, delayMs = 60): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		const workspace = this.app.workspace as { getLeaf?: (split: boolean) => { openFile?: (file: TFile, openState?: OpenViewState) => Promise<void>; view?: { containerEl?: HTMLElement } } };
		const leaf = workspace.getLeaf?.(false);
		const preview = { state: { mode: 'preview', source: false } };
		if (leaf?.openFile) await leaf.openFile(file, preview);
		else await this.app.workspace.openLinkText(path, path, false, preview);
		const started = Date.now();
		const deliver = (): boolean => {
			const root = leaf?.view?.containerEl;
			if (!(root instanceof HTMLElement)) return false;
			after(root);
			return true;
		};
		if (delayMs > 0) {
			window.setTimeout(() => { deliver(); }, delayMs);
			return;
		}
		if (deliver()) return;
		const timer = window.setInterval(() => {
			if (deliver() || Date.now() - started >= 2_000) window.clearInterval(timer);
		}, 16);
	}

	/** Met With / Taken only. Does not insert a visit. */
	private async attachCompanion(path: string): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		const picked = await this.promptCompanion();
		if (typeof picked !== 'string' || !picked.trim()) return;
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			assignProperty(data, 'Met With', picked);
			assignProperty(data, 'Taken', appendCompanionTaken(readProperty(data, 'Taken'), picked));
		});
	}

	/** Daypart bucket for the card's return line. Uses cached Attempt Log counts. */
	cardReturnBucket(path: string): 'Try' | 'Avoid' | 'Unsure' | 'Untried' {
		const file = this.app.vault.getFileByPath(path);
		return currentReturnBucket({
			buckets: this.cachedAttemptBuckets(path) ?? {},
			grid: this.settings.availabilityGrid,
			thresholds: this.digestThresholds(),
			overrides: file ? this.slotOverridesFor(file) : [],
		});
	}

	private shouldAskCoverage(path: string): boolean {
		return campaignIsActive(this.campaign) && !isCovered(this.campaign, path);
	}

	private coveragePronounFor(path: string): 'him' | 'her' | 'them' {
		const file = this.app.vault.getFileByPath(path);
		const gender = file ? readProperty(this.app.metadataCache.getFileCache(file)?.frontmatter, 'Gender') : null;
		return coveragePronoun(gender);
	}

	private async consumeCoverage(path: string, outcome: VisitOutcome): Promise<void> {
		if (outcome !== 'home') {
			this.coverageDecisions.delete(path);
			return;
		}
		const decision = this.coverageDecisions.get(path);
		this.coverageDecisions.delete(path);
		if (decision === 'yes') {
			await this.markCovered(path);
			return;
		}
		if (decision === 'no' || decision === 'skip') return;
		if (!this.shouldAskCoverage(path) || !this.campaign) return;
		const yes = await askCampaignCovered(this.app, this.campaign.name, this.coveragePronounFor(path), this.buttonAccent(path));
		if (yes) await this.markCovered(path);
	}

	private async markCovered(path: string): Promise<void> {
		if (!this.campaign || isCovered(this.campaign, path)) return;
		this.campaign = withCovered(this.campaign, path);
		await this.persist();
		for (const callback of this.viewRefreshers) callback();
	}

	private slotOverridesFor(file: TFile): SlotOverride[] {
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		return parseSlotOverrides(readProperty(frontmatter, SLOT_OVERRIDE_PROPERTY));
	}

	private openSlotOverride(path: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		const modal = new SlotOverrideModal(this.app, this.slotOverridesFor(file), (next) => {
			void this.writeSlotOverrides(file, next);
		});
		modal.buttonAccent = this.buttonAccent(path);
		modal.open();
	}

	private async writeSlotOverrides(file: TFile, overrides: readonly SlotOverride[]): Promise<void> {
		const lines = overrides.map((item) => formatSlotOverride(item));
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			if (lines.length === 0) removeProperty(data, SLOT_OVERRIDE_PROPERTY);
			else assignProperty(data, SLOT_OVERRIDE_PROPERTY, lines);
		});
		await this.enqueueDigestRewrite(file, overrides);
		for (const callback of this.viewRefreshers) callback();
	}

	private async moveHub(path: string, label: string): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		let moved = false;
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			const current = readProperty(data, 'Hub');
			const list: unknown[] = [];
			if (Array.isArray(current)) {
				for (const item of current) list.push(item);
			} else if (current != null && current !== '') {
				list.push(current);
			}
			const next = moveHubLeft(list, label);
			if (!next) return;
			moved = true;
			assignProperty(data, 'Hub', next);
			this.hubOverride.set(file.path, next.slice());
		});
		if (moved) {
			this.refreshOpenNoteChrome();
			for (const callback of this.viewRefreshers) callback();
		}
	}

	promptUrgencyMenu(path: string, _displayName: string, event: MouseEvent): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		const inactive = this.noteIsInactive(file);
		dismissOpenMenus(event.view?.document ?? document);
		const slot = event.currentTarget instanceof HTMLElement
			? event.currentTarget
			: event.target instanceof HTMLElement
				? event.target
				: null;
		if (!slot) return;
		openUrgencyPopover(slot, [
			{ title: 'Home', icon: 'door-open', run: () => { void this.writeVisit(file, 'home').catch((error: unknown) => new Notice(this.friendlyError(error))); } },
			{ title: 'Not home', icon: 'door-closed', run: () => { void this.writeVisit(file, 'miss').catch((error: unknown) => new Notice(this.friendlyError(error))); } },
			{ title: 'Log past visit', icon: 'rotate-ccw-clock', run: () => { this.promptPastVisit(file); } },
			{
				title: inactive ? 'Unarchive' : 'Archive',
				icon: inactive ? 'archive-restore' : 'archive',
				run: () => { this.confirmArchive(file); },
			},
			{ title: 'Snooze', icon: 'moon', run: () => { this.openSnoozeModal(path, file.basename); } },
		], this.buttonAccent(path));
		keepMenuOnScreen(slot);
	}

	private openSnoozeModal(path: string, displayName: string): void {
		const until = this.snoozeUntilFor(path);
		const label = this.snoozeLabelFor(path);
		const modal = new UrgencySnoozeModal(this.app, cardPersonTitle(displayName, true), { until, label }, (next) => {
			void this.applySnooze(path, next);
		});
		modal.buttonAccent = this.buttonAccent(path);
		modal.open();
	}

	promptPriority(path: string, displayName: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const current = finiteVisitCount(readProperty(frontmatter, 'Priority')) ?? 0;
		const modal = new PrioritySliderModal(this.app, displayName, current, (priority) => {
			void this.writePriority(file, priority).catch((error: unknown) => new Notice(this.friendlyError(error)));
		});
		modal.buttonAccent = this.buttonAccent(path);
		modal.open();
	}

	requestBulkStop(): void {
		this.bulkAborted = true;
	}

	previewBulk(files: TFile[], force: boolean): { pending: number; skipped: number } {
		return this.summarizeWork(files.map((file) => this.snapshot(file)), force);
	}

	async countBulk(files: TFile[], force: boolean): Promise<{ pending: number; skipped: number }> {
		return this.summarizeWork(await this.noteSnapshots(files), force);
	}

	private summarizeWork(notes: NoteSnapshot[], force: boolean): { pending: number; skipped: number } {
		const withAddress = notes.filter((note) => readAddress(note.frontmatter, this.settings.addressProperty)).length;
		const missingLocation = planGeocodeWork(notes, this.settings, false).length;
		return {
			pending: force ? withAddress : missingLocation,
			skipped: withAddress - missingLocation,
		};
	}

	async runBulk(choice: BulkGeocodeChoice, report: (message: string) => void): Promise<void> {
		if (this.bulkRunning) {
			new Notice('Bulk geocode is already running.');
			return;
		}
		if (!this.settingsReady()) return;

		const files = collectNotes(this.app, choice);
		if (choice.scope === 'folder' && !this.folderExists(choice.folderPath)) {
			new Notice('That folder was not found.');
			report('That folder was not found.');
			return;
		}

		report('Reading notes…');
		this.bulkRunning = true;
		this.bulkAborted = false;
		let migrated = 0;
		let cities = 0;
		try {
			const snapshots = await this.noteSnapshots(files);
			const filled = await this.writeMigrations(snapshots);
			migrated = filled.visits;
			cities = filled.cities;
			const withAddress = snapshots.filter((note) => readAddress(note.frontmatter, this.settings.addressProperty)).length;
			const work = planGeocodeWork(snapshots, this.settings, choice.force);
			const skipped = choice.force ? 0 : Math.max(0, withAddress - work.length);
			if (work.length === 0) {
				const message = `No notes need geocoding. Skipped ${skipped}. Filled Successful Visits on ${migrated}. Filled City on ${cities}.`;
				new Notice(message);
				report(message);
				return;
			}
			await this.geocodeQueue(work, choice.force, skipped, migrated, cities, report);
		} finally {
			this.bulkRunning = false;
		}
	}

	async runSuccessfulVisitsFill(choice: Pick<BulkGeocodeChoice, 'scope' | 'folderPath'>, report: (message: string) => void): Promise<void> {
		if (this.bulkRunning) {
			new Notice('A bulk run is already running.');
			return;
		}
		if (choice.scope === 'folder' && !this.folderExists(choice.folderPath)) {
			new Notice('That folder was not found.');
			report('That folder was not found.');
			return;
		}
		const files = collectNotes(this.app, choice);
		this.bulkRunning = true;
		this.bulkAborted = false;
		try {
			report('Reading notes…');
			const filled = await this.writeMigrations(await this.noteSnapshots(files));
			const message = `Filled Successful Visits on ${filled.visits}. Filled City on ${filled.cities}.`;
			report(message);
			new Notice(message, 8_000);
		} finally {
			this.bulkRunning = false;
		}
	}

	private async geocodeQueue(
		work: GeocodeWorkItem[],
		force: boolean,
		skipped: number,
		migrated: number,
		cities: number,
		report: (message: string) => void,
	): Promise<void> {
		const progress = new Notice(`Geocoding 0 of ${work.length}…`, 0);
		let updated = 0;
		let fromCache = 0;
		let noMatch = 0;
		let failed = 0;
		let passed = 0;
		let stopped = false;

		try {
			for (let index = 0; index < work.length; index += 1) {
				if (this.bulkAborted) {
					stopped = true;
					break;
				}
				const item = work[index];
				if (!item) continue;
				const message = `Geocoding ${index + 1} of ${work.length}…`;
				progress.setMessage(message);
				report(message);
				const outcome = await this.geocodeWorkItem(item, force);
				if (outcome === 'updated') updated += 1;
				else if (outcome === 'cached') {
					updated += 1;
					fromCache += 1;
				} else if (outcome === 'none') noMatch += 1;
				else if (outcome === 'passed') passed += 1;
				else if (outcome === 'stopped') {
					stopped = true;
					failed += 1;
					break;
				} else if (outcome === 'cancelled') {
					stopped = true;
					break;
				} else failed += 1;
			}
		} finally {
			progress.hide();
		}

		const summary = `Updated ${updated} (${fromCache} from saved lookups). Skipped ${skipped}. Picker skipped ${passed}. No match ${noMatch}. Failed ${failed}. Filled Successful Visits on ${migrated}. Filled City on ${cities}.${stopped ? ' Stopped early.' : ''}`;
		report(summary);
		new Notice(summary, 10_000);
	}

	private async geocodeCurrent(): Promise<void> {
		const quiet = this.quietCreateGeocode;
		this.quietCreateGeocode = false;
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== 'md') {
			new Notice('Open a note to look up its address.');
			return;
		}
		if (!this.settingsReady()) return;

		// Read the file, not the metadata cache. Create may have just written
		// Address, and the cache can still show the previous frontmatter.
		const address = readAddress(await this.freshFrontmatter(file), this.settings.addressProperty);
		if (!address) {
			new Notice(`This note has no “${this.settings.addressProperty}” to look up.`);
			return;
		}

		const cached = getCached(this.geocodeCache, address);
		if (cached) {
			await this.presentHits(file, address, cached, quiet);
			return;
		}

		const notice = new Notice('Looking up address…', 0);
		try {
			const hits = await this.lookupAddress(address, true);
			await this.presentHits(file, address, hits, quiet);
		} catch (error) {
			new Notice(this.friendlyError(error));
		} finally {
			notice.hide();
		}
	}

	private async presentHits(file: TFile, address: string, hits: GeocodeHit[], quiet = false): Promise<void> {
		const verified = this.verifiedNewRvHit;
		this.verifiedNewRvHit = null;
		if (verified && addressesMatchOneForOne(address, verified.formattedAddress)) {
			const fresh = hits.find((hit) => addressesMatchOneForOne(hit.formattedAddress, verified.formattedAddress));
			await this.writeHit(file, address, fresh ?? verified, fresh ? hits : [verified, ...hits], !quiet);
			return;
		}
		const decision = decideGeocodePick(hits, this.settings.homeCounties);
		if (decision.hit) {
			await this.writeHit(file, address, decision.hit, hits, !quiet);
			if (quiet || this.pendingNewRvPath === file.path) this.armSettledVisitFocus(file);
			return;
		}
		this.openPicker(file, address, hits, quiet);
	}

	promptVisit(path: string, displayName: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) {
			new Notice('That note is not in the vault.');
			return;
		}
		const modal = new VisitConfirmModal(this.app, displayName, (answer) => {
			if (!answer) return;
			if (answer === 'past') {
				this.promptPastVisit(file);
				return;
			}
			if (answer === 'archive') {
				this.confirmArchive(file);
				return;
			}
			void this.writeVisit(file, answer).catch((error: unknown) => {
				new Notice(this.friendlyError(error));
			});
		});
		modal.buttonAccent = this.buttonAccent(file.path);
		modal.open();
	}

	private async writeVisit(file: TFile, outcome: VisitOutcome): Promise<void> {
		if (outcome === 'miss') {
			await this.commitInstantMiss(file);
			return;
		}
		await this.logNoteHome(file);
	}

	/** In-note Not home. Same instant write as the card and the hub. */
	async logNoteMiss(file: TFile | { path: string }): Promise<boolean> {
		const note = this.asNoteFile(file);
		if (!note) throw new Error('RV log: that note is not in the vault.');
		await this.commitInstantMiss(note);
		return true;
	}

	/** The writers need a vault file. */
	private asNoteFile(file: TFile | { path?: string } | null | undefined): TFile | null {
		const path = file && typeof file.path === 'string' ? file.path : '';
		if (!path || TEMPLATE_FOLDER.test(path)) return null;
		if (file instanceof TFile) return file;
		const found = this.app.vault.getAbstractFileByPath(path);
		return found instanceof TFile ? found : null;
	}

	private missToastTimer = 0;

	private async commitInstantMiss(file: TFile): Promise<void> {
		await this.commitVisit(file, 'miss', '', emptyShare(), true);
		this.showNotHomeToast(file);
	}

	/** Confirmation. Sits above the phone nav and the desktop status bar. */
	private showLoggedToast(message: string): void {
		document.querySelectorAll('.rv-nh-toast').forEach((node) => node.remove());
		const toast = document.createElement('div');
		toast.className = 'rv-nh-toast';
		const text = document.createElement('span');
		text.className = 'rv-toast-text';
		fillToastText(text, message);
		toast.append(text);
		this.mountToast(toast);
		window.setTimeout(() => toast.remove(), 4500);
	}

	/** Measure the nav, toolbar, and status bar, and keep the toast above them. */
	private mountToast(toast: HTMLElement): void {
		document.body.appendChild(toast);
		watchBottomToast(toast);
	}

	private showNotHomeToast(file: TFile): void {
		if (this.missToastTimer) window.clearTimeout(this.missToastTimer);
		document.querySelectorAll('.rv-nh-toast').forEach((node) => node.remove());
		const toast = document.createElement('div');
		toast.className = 'rv-nh-toast';
		const text = document.createElement('span');
		text.className = 'rv-toast-text';
		const name = cardPersonTitle(file.basename, false);
		const nameEl = fillToastText(text, `Not home logged · ${name}`);
		const actions = document.createElement('span');
		actions.className = 'rv-toast-actions';
		const campaignOn = campaignIsActive(this.campaign);
		if (campaignOn && this.campaign) {
			const covered = document.createElement('button');
			covered.className = 'mod-covered';
			covered.type = 'button';
			const icon = document.createElement('span');
			icon.className = 'rv-toast-icon';
			setIcon(icon, 'book-check');
			const label = document.createElement('span');
			label.textContent = 'Covered';
			covered.append(icon, label);
			covered.addEventListener('click', () => {
				void this.coverInstantMiss(file, this.campaign?.name ?? '').then(() => covered.remove());
			});
			actions.appendChild(covered);
		}
		const timer = document.createElement('span');
		timer.className = 'rv-toast-timer';
		timer.appendChild(document.createElement('i'));
		toast.append(text, actions, timer);
		this.mountToast(toast);
		window.setTimeout(() => {
			if (nameEl && text.scrollWidth > text.clientWidth + 1) nameEl.remove();
		}, 0);
		this.missToastTimer = window.setTimeout(() => toast.remove(), 6000);
	}

	private async coverInstantMiss(file: TFile, name: string): Promise<void> {
		if (!name) return;
		await this.app.vault.process(file, (data) => {
			const info = getFrontMatterInfo(data);
			const body = data.slice(info.contentStart);
			const lines = body.split('\n');
			for (let index = lines.length - 1; index >= 0; index -= 1) {
				const line = lines[index] ?? '';
				const visit = parseLogBullet(line);
				if (!visit || visit.home || visit.covered) continue;
				lines[index] = `${line.replace(/\s+$/, '')} — covered ${name}`;
				return data.slice(0, info.contentStart) + lines.join('\n');
			}
			return data;
		});
		await this.markCovered(file.path);
	}

	ghostIconForCard(path: string): 'hourglass' | 'moon' | 'ban' | null {
		if (this.snoozeActiveFor(path)) return 'moon';
		const file = this.app.vault.getFileByPath(path);
		const frontmatter = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
		const priority = finiteVisitCount(readProperty(frontmatter, 'Priority'));
		const days = propertyDays(readProperty(frontmatter, 'Last Spoke'));
		if (days != null && insidePriorityFloor(days, priority, FRESH_VISIT_DAYS)) return 'hourglass';
		return null;
	}

	snoozeActiveFor(path: string): boolean {
		return snoozeActive(this.snoozeUntilFor(path), new Date());
	}

	/** The note's urgency color, used on that note's modal buttons. */
	buttonAccent(path: string): string {
		if (this.snoozeActiveFor(path)) return SNOOZE_SLATE;
		const data = this.noteFrontmatter(path);
		if (!data) return '';
		const priority = finiteVisitCount(readProperty(data, 'Priority'));
		const daysOf = (key: string): number | null => {
			const raw = dateTextFromUnknown(readProperty(data, key));
			return raw ? calendarDaysSince(raw, new Date()) : null;
		};
		const colors = urgencyColorsFor(this.settings.urgencyPalette, this.settings.urgencyCustomColors);
		const spoken = urgencyFromSpoke(daysOf('Last Spoke'), priority, this.settings, this.snoozeUntilFor(path), new Date(), colors);
		return spoken.color;
	}

	snoozeLabelFor(path: string): string {
		const label = readProperty(this.noteFrontmatter(path), SNOOZE_LABEL_PROPERTY);
		return typeof label === 'string' ? label.trim() : '';
	}

	snoozeDaysLeftFor(path: string): number {
		const until = this.snoozeUntilFor(path);
		if (!until) return 0;
		return snoozeDaysLeft(until, new Date());
	}

	passesSnoozeFilter(path: string): boolean {
		const filter = this.settings.snoozeListFilter;
		if (filter !== 'snoozed' && filter !== 'awake') return true;
		const active = this.snoozeActiveFor(path);
		return filter === 'snoozed' ? active : !active;
	}

	/** In-note Home. Same write as the card, including literature, media, and lessons. */
	async logNoteHome(file: TFile | { path: string }): Promise<boolean> {
		const note = this.asNoteFile(file);
		if (!note) throw new Error('RV log: that note is not in the vault.');
		const shareBox = { share: emptyShare() };
		const companion = await this.promptCompanion(note.path, shareBox);
		if (companion === false) return false;
		await this.commitVisit(note, 'home', companion, shareBox.share);
		return true;
	}

	/**
	 * `Name 2` when `Name` is already a note. `ignorePath` is the file being renamed.
	 */
	uniqueNewRvTitle(title: string, ignorePath?: string): string {
		const taken: string[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (ignorePath && file.path === ignorePath) continue;
			taken.push(file.basename);
		}
		return filenameCollision(title, taken);
	}

	private async commitVisit(file: TFile, outcome: VisitOutcome, companion: string, share: VisitShare, silent = false): Promise<void> {
		const before = await this.app.vault.read(file);
		const now = new Date();
		const coveredName = this.coverageDecisions.get(file.path) === 'yes' ? (this.campaign?.name ?? '') : '';
		const info = getFrontMatterInfo(before);
		const body = before.slice(info.contentStart);
		const notesProperty = outcome === 'home' ? nextVisitNotesProperty(body) : null;
		const nextBody = applyVisitBody(body, outcome, now, companion, share, coveredName);
		await this.writeVisitHeadThenBody(file, nextBody, (data) => {
			applyVisitFrontmatter(data, outcome, now, companion, share);
		});
		await this.rememberShare(share);
		await this.restabilizeCompanions(file);
		await this.consumeCoverage(file.path, outcome);
		if (!silent) {
			const label = outcome === 'home' ? 'Home' : 'Not home';
			const name = cardPersonTitle(file.basename, true);
			this.showLoggedToast(`${label} logged on “${name}”.`);
		}
		await this.afterVisitWrite(file, outcome, notesProperty);
	}

	/** Log past visit, from the priority badge, the note's button, or the command. */
	promptPastVisit(file: TFile): void {
		void this.openPastVisit(file);
	}

	private async openPastVisit(file: TFile): Promise<void> {
		const campaign = this.campaign;
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const study = resolveStatus(readProperty(frontmatter, 'Status'), finiteVisitCount(readProperty(frontmatter, 'Priority'))) === 'Study';
		const defaults = await this.studyDefaults(file.path);
		const past = new VisitEditModal(this.app, {
			title: `Log past visit on “${cardPersonTitle(file.basename, false)}”`,
			recentCompanions: this.recentCompanionNames(),
			campaign: campaign ? {
				name: campaign.name,
				start: campaign.start,
				end: campaign.end,
				pronoun: coveragePronoun(readProperty(frontmatter, 'Gender')),
			} : null,
			covered: true,
			share: this.shareFieldOptions(study, defaults),
			onCovered: (covered) => {
				this.coverageDecisions.set(file.path, covered ? 'yes' : 'no');
			},
			onSave: (facts) => {
				void this.writePastVisit(file, facts).catch((error: unknown) => {
					new Notice(this.friendlyError(error));
				});
			},
		});
		past.buttonAccent = this.buttonAccent(file.path);
		past.open();
	}

	private async writePastVisit(file: TFile, facts: VisitFacts): Promise<void> {
		const companion = facts.home ? formatStoredCompanion(facts.companion) : '';
		const visit: VisitFacts = { ...facts, companion };
		const current = await this.app.vault.read(file);
		const info = getFrontMatterInfo(current);
		const body = current.slice(info.contentStart);
		const remaining = listVisits(body).map(visitFacts);
		const notesProperty = visit.home ? nextVisitNotesProperty(current) : null;
		const nextBody = insertVisit(body, visit, { now: new Date(), notesProperty });
		await this.writeVisitHeadThenBody(file, nextBody, (data) => {
			applyVisitChangeFrontmatter(data, { added: visit, remaining });
		});
		await this.restabilizeCompanions(file);
		await this.rememberShare({
			publications: visit.publications ?? '',
			media: visit.media ?? '',
			lesson: visit.lesson ?? '',
			lessonFrom: visit.lessonFrom ?? '',
			lessonTo: visit.lessonTo ?? '',
			extraLesson: visit.extraLesson ?? '',
			extraFrom: visit.extraFrom ?? '',
			extraTo: visit.extraTo ?? '',
		});
		await this.consumeCoverage(file.path, visit.home ? 'home' : 'miss');
		new Notice(`Logged ${describeVisit(visit)} on “${file.basename}”.`);
		await this.afterVisitWrite(file, visit.home ? 'home' : 'miss', notesProperty);
	}

	/** The card menu, the note badge, and rvLog.js all land here after the write. */
	private scheduleOpenNoteRepaint(): void {
		this.refreshOpenNoteChrome();
		this.repaintOpenUrgency();
		this.repaintOpenMapPins();
		for (const delay of [0, 50, 200, 600, 1200]) {
			window.setTimeout(() => {
				if (this.unloaded) return;
				this.repaintOpenUrgency();
				this.refreshOpenNoteChrome();
				this.repaintOpenMapPins();
			}, delay);
		}
	}

	/** An open in-note map keeps the pin list from when it opened. Repaint it in place. */
	private repaintOpenMapPins(): void {
		for (const canvas of this.mapCanvases) canvas.reloadPins?.();
	}

	/** Digest, open the new notes box, then the priority nudge. */
	private async afterVisitWrite(file: TFile, outcome: VisitOutcome, notesProperty: string | null): Promise<void> {
		await this.enqueueDigestRewrite(file);
		this.scheduleOpenNoteRepaint();
		for (const callback of this.viewRefreshers) {
			try {
				callback();
			} catch {
				/* A map refresh must not swallow the Not home toast. */
			}
		}
		if (outcome === 'home') await this.focusVisitNotes(file, notesProperty);
		await this.maybeNudgePriority(file, outcome);
	}

	private async restabilizeCompanions(file: TFile): Promise<void> {
		const current = await this.app.vault.read(file);
		const linked = this.stabilizeCompanionFrontmatter(current);
		if (linked !== current) await this.app.vault.modify(file, linked);
	}

	/** The open note, when it is a return visit. The visit commands are not offered anywhere else. */
	private activeReturnVisit(): TFile | null {
		const file = this.activeMarkdownFile();
		return file && this.isReturnVisit(this.noteFrontmatter(file.path)) ? file : null;
	}

	private activeMarkdownFile(): TFile | null {
		const file = this.app.workspace.getActiveFile();
		return file && file.extension === 'md' ? file : null;
	}

	private async readVisits(file: TFile): Promise<{ list: VisitEntry[]; offset: number }> {
		const data = await this.app.vault.read(file);
		const info = getFrontMatterInfo(data);
		return {
			list: listVisits(data.slice(info.contentStart)),
			offset: data.slice(0, info.contentStart).split('\n').length - 1,
		};
	}

	private openVisitMenu(sourcePath: string, target: VisitTarget, _evt: MouseEvent): void {
		const file = this.app.vault.getFileByPath(sourcePath);
		if (!file) return;
		void this.openVisitTarget(file, target, 'edit');
	}

	private async openVisitTarget(file: TFile, target: VisitTarget, action: 'edit' | 'delete'): Promise<void> {
		const { list, offset } = await this.readVisits(file);
		const entry = resolveVisit(list, {
			when: target.when,
			home: target.home,
			ordinal: target.ordinal,
			headingLine: target.fileLine == null ? null : target.fileLine - offset,
		});
		if (!entry) {
			new Notice('That visit is no longer on the note.');
			return;
		}
		const hint = hintFor(list, entry);
		if (action === 'edit') this.promptEditVisit(file, entry, hint);
		else this.confirmDeleteVisit(file, entry, hint);
	}

	private async pickVisit(file: TFile): Promise<void> {
		const { list } = await this.readVisits(file);
		if (list.length === 0) {
			new Notice(`No visits on “${file.basename}”.`);
			return;
		}
		const picker = new VisitPickModal(this.app, list, (entry) => this.promptEditVisit(file, entry, hintFor(list, entry)));
		picker.buttonAccent = this.buttonAccent(file.path);
		picker.open();
	}

	private promptEditVisit(file: TFile, entry: VisitEntry, hint: VisitHint): void {
		void this.openEditVisit(file, entry, hint);
	}

	private async openEditVisit(file: TFile, entry: VisitEntry, hint: VisitHint): Promise<void> {
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const study = resolveStatus(readProperty(frontmatter, 'Status'), finiteVisitCount(readProperty(frontmatter, 'Priority'))) === 'Study';
		const defaults = await this.studyDefaults(file.path);
		const campaign = this.campaign;
		const editor = new VisitEditModal(this.app, {
			title: 'Edit visit',
			initial: visitFacts(entry),
			recentCompanions: this.recentCompanionNames(),
			campaign: campaign ? {
				name: campaign.name,
				start: campaign.start,
				end: campaign.end,
				pronoun: coveragePronoun(readProperty(frontmatter, 'Gender')),
			} : null,
			covered: Boolean(campaign && entry.covered === campaign.name),
			share: this.shareFieldOptions(study, defaults),
			onSave: (facts) => {
				void this.changeVisit(file, hint, facts).catch((error: unknown) => new Notice(this.friendlyError(error)));
			},
			deleteMessage: this.deleteVisitMessage(entry),
			onDelete: () => {
				void this.changeVisit(file, hint, null).catch((error: unknown) => new Notice(this.friendlyError(error)));
			},
		});
		editor.buttonAccent = this.buttonAccent(file.path);
		editor.open();
	}

	private deleteVisitMessage(entry: VisitEntry): string {
		const parts = entry.home
			? 'its stamp and notes, its Attempt Log line, and what it added to Visits, Successful Visits, Last Attempted, Last Spoke, and Taken'
			: 'its Attempt Log line, and what it added to Visits and Last Attempted';
		return `Delete ${describeVisit(entry)}? This removes ${parts}. Met is not changed. Met With is not changed.`;
	}

	private confirmDeleteVisit(file: TFile, entry: VisitEntry, hint: VisitHint): void {
		const modal = new ConfirmActionModal(this.app, {
			title: 'Delete visit',
			message: this.deleteVisitMessage(entry),
			confirmText: 'Delete visit',
			warning: true,
			onConfirm: () => {
				void this.changeVisit(file, hint, null).catch((error: unknown) => new Notice(this.friendlyError(error)));
			},
		});
		modal.buttonAccent = this.buttonAccent(file.path);
		modal.open();
	}

	/** Edit (`facts`) or delete (`null`) one visit, body and frontmatter together. */
	private async changeVisit(file: TFile, hint: VisitHint, facts: VisitFacts | null): Promise<void> {
		const added = facts ? { ...facts, companion: facts.home ? formatStoredCompanion(facts.companion) : '' } : null;
		const current = await this.app.vault.read(file);
		const info = getFrontMatterInfo(current);
		const body = current.slice(info.contentStart);
		const list = listVisits(body);
		const entry = resolveVisit(list, hint);
		if (!entry) {
			new Notice('That visit is no longer on the note.');
			return;
		}
		const applied: VisitChange = {
			removed: visitFacts(entry),
			added,
			remaining: list.filter((other) => other !== entry).map(visitFacts),
			removedNotesProperty: entry.notesProperty,
		};
		const nextBody = added ? editVisit(body, entry, added, new Date()) : removeVisit(body, entry);
		await this.writeVisitHeadThenBody(file, nextBody, (data) => {
			applyVisitChangeFrontmatter(data, applied);
		});
		await this.restabilizeCompanions(file);
		await this.syncEditedCoverage(file.path, applied);
		await this.enqueueDigestRewrite(file);
		this.scheduleOpenNoteRepaint();
		for (const callback of this.viewRefreshers) callback();
		new Notice(added ? `Saved ${describeVisit(added)}.` : `Deleted the visit on “${file.basename}”.`);
	}

	private async syncEditedCoverage(path: string, change: VisitChange): Promise<void> {
		if (!this.campaign) return;
		const name = this.campaign.name;
		const before = change.removed?.covered ?? '';
		const after = change.added?.covered ?? '';
		const others = change.remaining.some((visit) => visit.covered === name);
		if (after === name) {
			await this.markCovered(path);
			return;
		}
		if (before === name && !others && isCovered(this.campaign, path)) {
			this.campaign = withoutCovered(this.campaign, path);
			await this.persist();
			for (const callback of this.viewRefreshers) callback();
		}
	}

	private promptAttributes(path: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter ?? null;
		const gender = sanitizeGender(readProperty(frontmatter, 'Gender')) ?? 'Man';
		const priority = finiteVisitCount(readProperty(frontmatter, 'Priority'));
		const status = resolveStatus(readProperty(frontmatter, 'Status'), priority);
		const years = ageYears(readProperty(frontmatter, 'Age'));
		const modal = new EditAttributesModal(this.app, {
			name: cardPersonTitle(file.basename, true),
			gender,
			status,
			age: years == null ? '' : String(years),
			ageExact: readProperty(frontmatter, 'Age Exact') === true,
		}, (next) => {
			if (!next) return;
			void this.applyAttributes(file, next);
		});
		modal.buttonAccent = this.buttonAccent(path);
		modal.open();
	}

	private async applyAttributes(
		file: TFile,
		next: { name: string; gender: 'Man' | 'Woman'; status: RvStatus; age: string; ageExact: boolean },
	): Promise<void> {
		const before = cardPersonTitle(file.basename, true);
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			assignProperty(data, 'Gender', next.gender);
			const priority = finiteVisitCount(readProperty(data, 'Priority')) ?? 0;
			const current = resolveStatus(readProperty(data, 'Status'), priority);
			const resolved = applyStatusPriority({ status: current, priority }, { status: next.status });
			assignProperty(data, 'Status', resolved.status);
			assignProperty(data, 'Priority', resolved.priority);
			const years = ageYears(next.age);
			if (years == null) {
				removeProperty(data, 'Age');
				removeProperty(data, 'Age Exact');
			} else {
				assignProperty(data, 'Age', years);
				assignProperty(data, 'Age Exact', next.ageExact);
			}
			this.pinFrontmatter(file.path, data);
		});
		const current = this.app.vault.getFileByPath(file.path) ?? file;
		const nextBase = replacePersonName(current.basename, next.name);
		if (nextBase === current.basename) {
			for (const callback of this.viewRefreshers) callback();
			return;
		}
		await this.applyRename(current, nextBase, before, sanitizeNoteName(next.name) || before);
	}

	private async applyRename(file: TFile, nextBase: string, oldDisplay: string, newDisplay: string): Promise<void> {
		const parent = file.parent?.path ?? '';
		const dest = parent && parent !== '/' ? `${parent}/${nextBase}.md` : `${nextBase}.md`;
		const opens = this.holdOpenLeaves(file);
		await this.app.fileManager.renameFile(file, dest);
		const renamed = this.app.vault.getFileByPath(dest);
		if (!renamed) return;
		await this.app.vault.process(renamed, (data) => {
			const info = getFrontMatterInfo(data);
			const line = `> - ${formatVisitStamp(new Date())} — name ${oldDisplay} → ${newDisplay}`;
			return data.slice(0, info.contentStart) + appendLogLine(ensureAttemptLog(data.slice(info.contentStart)), line);
		});
		if (opens.length === 0) {
			await this.reopenRenamedNote(renamed, null);
			return;
		}
		for (const open of opens) await this.reopenOnLeaf(open.leaf, renamed, open.held);
	}

	/** The first open tab. Every tab is reopened from {@link holdOpenLeaves}. */
	private holdNoteView(file: TFile): { mode: string; source: boolean; ephemeral: Record<string, unknown>; scrollTop: number } | null {
		return this.holdOpenLeaves(file)[0]?.held ?? null;
	}

	/** Every tab that has this note open, with the view state from before the path changes. */
	private holdOpenLeaves(file: TFile): Array<{
		leaf: WorkspaceLeaf;
		held: { mode: string; source: boolean; ephemeral: Record<string, unknown>; scrollTop: number };
	}> {
		return this.app.workspace.getLeavesOfType('markdown')
			.filter((candidate) => candidate.view instanceof MarkdownView && candidate.view.file?.path === file.path)
			.map((leaf) => ({ leaf, held: this.captureLeaf(leaf) }));
	}

	/** Mode, source flag, and scroll from before the path changes. */
	private captureLeaf(leaf: WorkspaceLeaf): { mode: string; source: boolean; ephemeral: Record<string, unknown>; scrollTop: number } {
		if (!(leaf.view instanceof MarkdownView)) return { mode: 'preview', source: false, ephemeral: {}, scrollTop: 0 };
		const view = leaf.view;
		const live = view.getState();
		const leafState = leaf.getViewState().state;
		const fromLeaf = leafState && typeof leafState === 'object' ? leafState : {};
		const mode = typeof live.mode === 'string'
			? live.mode
			: typeof fromLeaf.mode === 'string' ? fromLeaf.mode : view.getMode();
		const source = typeof live.source === 'boolean'
			? live.source
			: typeof fromLeaf.source === 'boolean' ? fromLeaf.source : false;
		const raw = leaf.getEphemeralState();
		const ephemeral = raw && typeof raw === 'object' ? { ...raw as Record<string, unknown> } : {};
		const scroller = view.containerEl.querySelector('.markdown-preview-view, .cm-scroller');
		const scrollTop = scroller instanceof HTMLElement ? scroller.scrollTop : 0;
		if (typeof ephemeral.scroll !== 'number') ephemeral.scroll = scrollTop;
		return { mode, source, ephemeral, scrollTop };
	}

	/**
	 * Reading view is emptied and opened again so hidden leftovers from another plugin go away.
	 * Live Preview is emptied and opened again on the same leaf, so the tab and its
	 * history stay and the buttons hydrate. Mode, source, and scroll come back.
	 */
	private async reopenRenamedNote(
		file: TFile,
		held: { mode: string; source: boolean; ephemeral: Record<string, unknown>; scrollTop: number } | null,
	): Promise<void> {
		const leaves = this.app.workspace.getLeavesOfType('markdown');
		let leaf = leaves.find((candidate) => candidate.view instanceof MarkdownView && candidate.view.file?.path === file.path);
		if (!leaf) leaf = this.app.workspace.getLeaf(false);
		if (!leaf) return;
		await this.reopenOnLeaf(leaf, file, held);
	}

	private async reopenOnLeaf(
		leaf: WorkspaceLeaf,
		file: TFile,
		held: { mode: string; source: boolean; ephemeral: Record<string, unknown>; scrollTop: number } | null,
	): Promise<void> {
		const mode = held?.mode ?? 'preview';
		const source = held?.source ?? false;
		const livePreview = mode === 'source' && source === false;
		if (livePreview && held) {
			await this.reopenSameLeaf(leaf, file, held);
			return;
		}
		const reading = mode === 'preview';
		this.keepRenameMode = true;
		try {
			if (reading) {
				try {
					await leaf.setViewState({ type: 'empty', state: {} });
				} catch {
					/* Opening the file below still replaces the view. */
				}
			}
			await leaf.openFile(file, { active: true, state: { mode, source } });
			const opened = leaf.view;
			if (reading && opened instanceof MarkdownView) {
				const preview = opened.previewMode;
				if (preview && typeof preview.rerender === 'function') preview.rerender(true);
			}
			if (held) {
				const state = leaf.getViewState();
				const inner = state.state && typeof state.state === 'object' ? { ...state.state } : {};
				inner.mode = held.mode;
				inner.source = held.source;
				inner.file = file.path;
				await leaf.setViewState({ ...state, state: inner }, held.ephemeral);
				this.applyHeldScroll(leaf, held);
			}
		} finally {
			this.keepRenameMode = false;
		}
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		const shown = view.containerEl;
		this.detachStaleFields(this.leafHost(leaf, shown));
		const win = shown.ownerDocument.defaultView;
		if (held && win && typeof win.requestAnimationFrame === 'function') {
			win.requestAnimationFrame(() => {
				if (!this.unloaded) this.applyHeldScroll(leaf, held);
			});
		}
	}

	/**
	 * Empty this Live Preview leaf, then open the renamed note in it again.
	 * The same leaf keeps the tab and its history. A new view is what lets the fields mount.
	 */
	private async reopenSameLeaf(
		leaf: WorkspaceLeaf,
		file: TFile,
		held: { mode: string; source: boolean; ephemeral: Record<string, unknown>; scrollTop: number },
	): Promise<void> {
		this.keepRenameMode = true;
		try {
			try {
				await leaf.setViewState({ type: 'empty', state: {} });
			} catch {
				/* Opening the file below still replaces the view. */
			}
			await leaf.openFile(file, { active: true, state: { mode: held.mode, source: held.source } });
			const state = leaf.getViewState();
			const inner = state.state && typeof state.state === 'object' ? { ...state.state } : {};
			inner.mode = held.mode;
			inner.source = held.source;
			inner.file = file.path;
			await leaf.setViewState({ ...state, state: inner }, held.ephemeral);
			this.applyHeldScroll(leaf, held);
			const view = leaf.view;
			const win = view instanceof MarkdownView ? view.containerEl.ownerDocument.defaultView : null;
			if (win && typeof win.requestAnimationFrame === 'function') {
				win.requestAnimationFrame(() => {
					if (!this.unloaded) this.applyHeldScroll(leaf, held);
				});
			}
		} finally {
			this.keepRenameMode = false;
		}
	}

	/** Put the saved scroll back on the leaf and on the preview or source scroller. */
	private applyHeldScroll(
		leaf: WorkspaceLeaf,
		held: { ephemeral: Record<string, unknown>; scrollTop: number },
	): void {
		leaf.setEphemeralState(held.ephemeral);
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		const scroller = view.containerEl.querySelector('.markdown-preview-view, .cm-scroller');
		if (scroller instanceof HTMLElement) scroller.scrollTop = held.scrollTop;
	}

	/** The leaf holds a hidden preview the markdown view no longer owns. */
	private leafHost(leaf: WorkspaceLeaf, fallback: HTMLElement): HTMLElement {
		const boxed = leaf as unknown as { containerEl?: unknown };
		return boxed.containerEl instanceof HTMLElement ? boxed.containerEl : fallback;
	}

	/**
	 * Hidden fields another plugin left from the previous path. One it is about
	 * to fill stays while it is visible. The watch covers the
	 * 0.5–3s window where a stale child can appear after the reopen.
	 */
	private detachStaleFields(root: HTMLElement): void {
		this.stopFieldSweep?.();
		this.stopFieldSweep = null;
		const drop = (afterLayout: boolean): void => {
			if (this.unloaded || !root.isConnected) return;
			const nodes = root.querySelectorAll(OLD_FIELD_LEFT);
			for (const node of Array.from(nodes)) {
				if (!(node instanceof HTMLElement) || !node.isConnected) continue;
				if (this.hiddenField(node, afterLayout)) node.remove();
			}
		};
		drop(false);
		const win = root.ownerDocument.defaultView;
		if (!win || typeof win.MutationObserver !== 'function' || typeof win.requestAnimationFrame !== 'function') return;
		let stopped = false;
		const observer = new win.MutationObserver(() => {
			if (!stopped) drop(false);
		});
		observer.observe(root, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
		});
		const started = Date.now();
		const stop = (): void => {
			if (stopped) return;
			stopped = true;
			observer.disconnect();
			if (this.stopFieldSweep === stop) this.stopFieldSweep = null;
		};
		const tick = (): void => {
			if (stopped) return;
			if (this.unloaded || !root.isConnected || Date.now() - started >= 4000) {
				if (!this.unloaded && root.isConnected) drop(true);
				stop();
				return;
			}
			drop(true);
			win.requestAnimationFrame(tick);
		};
		this.stopFieldSweep = stop;
		win.requestAnimationFrame(tick);
	}

	/** Such a field, or an ancestor of it, that is not on screen. */
	private hiddenField(node: HTMLElement, afterLayout: boolean): boolean {
		if (node.hidden || node.getAttribute('aria-hidden') === 'true') return true;
		const styleAttr = (node.getAttribute('style') ?? '').replace(/\s/g, '').toLowerCase();
		if (styleAttr.includes('display:none') || styleAttr.includes('visibility:hidden')) return true;
		const view = node.ownerDocument.defaultView;
		if (!view) return afterLayout && node.getClientRects().length === 0;
		try {
			let current: HTMLElement | null = node;
			while (current) {
				if (current.hidden) return true;
				const style = view.getComputedStyle(current);
				if (style.display === 'none' || style.visibility === 'hidden') return true;
				current = current.parentElement;
			}
		} catch {
			return afterLayout && node.getClientRects().length === 0;
		}
		return afterLayout && node.getClientRects().length === 0;
	}

	confirmArchive(file: TFile): void {
		const inactive = this.noteIsInactive(file);
		const modal = new ConfirmActionModal(this.app, inactive ? {
			title: 'Unarchive RV',
			message: `Set “${file.basename}” back to Active with Priority 1? The note and its visits stay.`,
			confirmText: 'Unarchive',
			warning: false,
			onConfirm: () => {
				void this.archiveRv(file, false).catch((error: unknown) => new Notice(this.friendlyError(error)));
			},
		} : {
			title: 'Archive RV',
			message: `Set Priority on “${file.basename}” to 0? The note and its visits stay. It moves to Inactive, and you can unarchive it at any time.`,
			confirmText: 'Archive',
			warning: true,
			onConfirm: () => {
				void this.archiveRv(file, true).catch((error: unknown) => new Notice(this.friendlyError(error)));
			},
		});
		modal.buttonAccent = this.buttonAccent(file.path);
		modal.open();
	}

	private async archiveRv(file: TFile, archive: boolean): Promise<void> {
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			const priority = finiteVisitCount(readProperty(data, 'Priority')) ?? 0;
			const current = resolveStatus(readProperty(data, 'Status'), priority);
			const next = applyStatusPriority(
				{ status: current, priority },
				archive ? { status: 'Inactive', priority: 0 } : { status: 'Active', priority: 1 },
			);
			assignProperty(data, 'Status', next.status);
			assignProperty(data, 'Priority', next.priority);
			this.pinFrontmatter(file.path, data);
		});
		for (const callback of this.viewRefreshers) callback();
		new Notice(archive ? `Archived “${file.basename}”. Priority is 0.` : `Unarchived “${file.basename}”. Priority is 1.`);
	}

	/**
	 * Open the note in reading view and put the caret in the new notes box once.
	 * One scroll, then preventScroll. The waiter ends when that focus lands,
	 * or as soon as the user taps anywhere outside the box.
	 */
	private async focusVisitNotes(file: TFile, property: string | null): Promise<void> {
		if (this.unloaded) return;
		let data = '';
		try {
			data = await this.app.vault.read(file);
		} catch {
			data = '';
		}
		const info = getFrontMatterInfo(data);
		const lines = data.split('\n');
		const name = property ?? highestNotesKey(data.slice(info.contentStart));
		const fieldAt = name ? lines.findIndex((line) => notesKeyIn(line) === name) : -1;

		let leaf = this.app.workspace.getLeavesOfType('markdown')
			.find((candidate) => candidate.view instanceof MarkdownView && candidate.view.file?.path === file.path);
		if (leaf) {
			this.app.workspace.setActiveLeaf(leaf, { focus: false });
		} else {
			leaf = this.app.workspace.getLeaf(false);
			await leaf.openFile(file, { active: true, state: { mode: 'preview', source: false } });
		}
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		this.app.workspace.setActiveLeaf(leaf, { focus: true });
		this.openInReadingView(file, true);
		this.stopVisitFocus?.();
		this.stopVisitFocus = null;
		if (!name || fieldAt < 1) return;
		this.stopVisitFocus = armVisitNoteFocus(view.containerEl, name ?? '', () => this.markdownRoot(file.path), true);
	}

	/** The markdown leaf for `path`, after a preview remount replaces the old root. */
	private markdownRoot(path: string): HTMLElement | null {
		const leaf = this.app.workspace.getLeavesOfType('markdown')
			.find((candidate) => candidate.view instanceof MarkdownView && candidate.view.file?.path === path);
		const view = leaf?.view;
		return view instanceof MarkdownView ? view.containerEl : null;
	}

	/** Pull the caret into the visit textarea once the note's preview has settled. */
	private armSettledVisitFocus(file: TFile, notesKey = ''): void {
		const root = this.markdownRoot(file.path);
		if (!root) return;
		this.stopVisitFocus?.();
		this.stopVisitFocus = armVisitNoteFocus(root, notesKey, () => this.markdownRoot(file.path));
		placeVisitNoteFocus(root, '', 0);
	}

	private openPicker(file: TFile, address: string, hits: GeocodeHit[], quiet = false): void {
		const settleNotes = (): void => { this.armSettledVisitFocus(file); };
		const modal = new GeocodeSuggestModal(
			this.app,
			hits,
			(hit) => {
				void this.writeHit(file, address, hit, hits, !quiet).catch((error: unknown) => {
					new Notice(this.friendlyError(error));
				}).finally(settleNotes);
			},
			() => { settleNotes(); },
		);
		modal.buttonAccent = this.buttonAccent(file.path);
		modal.open();
	}

	private async geocodeWorkItem(item: GeocodeWorkItem, force: boolean): Promise<'updated' | 'cached' | 'none' | 'failed' | 'stopped' | 'cancelled' | 'passed'> {
		const file = this.app.vault.getFileByPath(item.path);
		if (!file) return 'failed';
		const cached = force ? undefined : getCached(this.geocodeCache, item.address);
		try {
			const results = cached ?? await this.lookupAddress(item.address, true, () => this.bulkAborted);
			if (results.length === 0) return 'none';
			const decision = decideGeocodePick(results, this.settings.homeCounties);
			let hit = decision.hit;
			if (!hit) {
				if (this.bulkAborted) return 'cancelled';
				hit = await this.askForHit(file, results);
				if (!hit) return this.bulkAborted ? 'cancelled' : 'passed';
			}
			await this.writeHit(file, item.address, hit, results, false);
			return cached ? 'cached' : 'updated';
		} catch (error) {
			if (error instanceof CancelledError) return 'cancelled';
			if (error instanceof GeocodeRequestError && (error.status === 401 || error.status === 403 || error.status === 429)) {
				new Notice(this.friendlyError(error));
				return 'stopped';
			}
			const message = error instanceof Error ? error.message : 'Geocoding failed.';
			console.error('RV Locator:', redactSecrets(message, this.settings.geoapifyApiKey));
			return 'failed';
		}
	}

	private askForHit(file: TFile, hits: GeocodeHit[]): Promise<GeocodeHit | null> {
		return new Promise((resolve) => {
			let settled = false;
			const finish = (hit: GeocodeHit | null) => {
				if (settled) return;
				settled = true;
				resolve(hit);
			};
			const modal = new GeocodeSuggestModal(
				this.app,
				hits,
				(hit) => finish(hit),
				() => finish(null),
			);
			modal.heading = `Choose a location for ${file.basename}`;
			modal.buttonAccent = this.buttonAccent(file.path);
			modal.open();
		});
	}

	private async writeHit(file: TFile, queriedAddress: string, hit: GeocodeHit, results: GeocodeHit[], notify = true): Promise<void> {
		const pair = locationPair(hit);
		let mapLink = '';
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			applyGeocodeHit(data, hit, this.settings);
			const link = readProperty(data, this.settings.mapLinkProperty);
			mapLink = typeof link === 'string' ? link : '';
		});
		await this.app.vault.process(file, (data) => {
			let next = data;
			if (!isLockedAddressName(this.settings.locationProperty, this.settings.addressProperty)) {
				next = ensureQuotedLocationList(next, this.settings.locationProperty, pair, this.settings.addressProperty);
			}
			if (mapLink) next = refreshBodyMapLink(next, mapLink);
			return next;
		});
		this.remember([queriedAddress], results);
		await this.persist();
		if (notify) new Notice(`Saved coordinates on “${file.basename}”. Address was not changed.`);
	}

	async lookupAddress(
		address: string,
		ignoreCache: boolean,
		aborted: () => boolean = () => false,
		bias?: GeocodeBias | null,
	): Promise<GeocodeHit[]> {
		if (!ignoreCache && !bias) {
			const cached = getCached(this.geocodeCache, address);
			if (cached) return cached;
		}
		const results = await geocodeAddress(address, this.settings.geoapifyApiKey.trim(), {
			// Direct fetch only. Geoapify is not called through requestUrl or a geocode SDK.
			fetchImpl: fetch,
			sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
			pacer: this.pacer,
			aborted,
		}, this.settings.geoapifyRegion, bias);
		if (!bias) {
			this.remember([address], results);
			await this.persist();
		}
		return results;
	}

	/**
	 * Link every note at this address to the others, and copy the source note's
	 * already confirmed location onto the new note. Does not geocode.
	 */
	private async linkHousehold(sourcePath: string | null, created: TFile): Promise<void> {
		const source = sourcePath ? this.app.vault.getFileByPath(sourcePath) : null;
		const sourceFrontmatter = source ? await this.freshFrontmatter(source) : null;
		const createdFrontmatter = await this.freshFrontmatter(created);
		const sourceAddress = readAddress(sourceFrontmatter, this.settings.addressProperty) ?? '';
		const createdAddress = readAddress(createdFrontmatter, this.settings.addressProperty) ?? '';
		const samePlace = sourceAddress.length > 0 && addressesMatchOneForOne(createdAddress, sourceAddress);
		if (samePlace && sourceFrontmatter) await this.copyConfirmedLocation(created, sourceFrontmatter);
		await this.linkAddressGroup(createdAddress, samePlace && source ? source : null, created);
	}

	/** One-time pass for notes that already share an address. */
	private async linkAllHouseholds(): Promise<void> {
		const property = this.settings.addressProperty;
		const notes = this.liveNotes().filter((file) => this.mayBeReturnVisit(file)).map((file) => {
			const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const address = readAddress(frontmatter, property) ?? '';
			return { path: file.path, name: file.basename, addressKey: normalizeAddress(address), hub: readProperty(frontmatter, 'Hub') };
		});
		const plan = householdLinkNames(notes);
		let linked = 0;
		for (const [path, names] of plan) {
			const file = this.app.vault.getFileByPath(path);
			const note = notes.find((item) => item.path === path);
			if (!file || !note) continue;
			const next = mergeHouseholdHubs(note.hub, names);
			if (hubLabelList(note.hub) === hubLabelList(next)) continue;
			await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
				const data = frontmatter as Record<string, unknown>;
				assignProperty(data, 'Hub', next);
				this.hubOverride.set(file.path, next.slice());
			});
			linked += 1;
		}
		this.refreshOpenNoteChrome();
		for (const callback of this.viewRefreshers) callback();
		new Notice(linked > 0 ? `Linked ${linked} household notes.` : 'Household links are already in place.');
	}

	private async linkAddressGroup(address: string, source: TFile | null, created: TFile): Promise<void> {
		const key = normalizeAddress(address);
		const files = key
			? this.liveNotes().filter((file) => {
				if (!this.mayBeReturnVisit(file)) return false;
				const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
				const noteAddress = readAddress(frontmatter, this.settings.addressProperty) ?? '';
				return normalizeAddress(noteAddress) === key;
			})
			: [];
		if (!files.some((file) => file.path === created.path)) files.push(created);
		if (source && !files.some((file) => file.path === source.path)) files.push(source);
		if (files.length < 2) return;
		const names = files.map((file) => file.basename);
		for (const file of files) {
			const others = names.filter((name) => name !== file.basename);
			await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
				const data = frontmatter as Record<string, unknown>;
				const next = mergeHouseholdHubs(readProperty(data, 'Hub'), others);
				assignProperty(data, 'Hub', next);
				this.hubOverride.set(file.path, next.slice());
			});
		}
		this.refreshOpenNoteChrome();
		for (const callback of this.viewRefreshers) callback();
	}

	private async copyConfirmedLocation(
		created: TFile,
		sourceFrontmatter: Record<string, unknown> | null,
	): Promise<void> {
		if (!sourceFrontmatter) return;
		const names = locationCopyNames(this.settings);
		await this.app.fileManager.processFrontMatter(created, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			for (const name of names) {
				const value = readProperty(sourceFrontmatter, name);
				if (value == null || value === '') continue;
				assignProperty(data, name, value);
			}
		});
		const point = latLonFromUnknown(readProperty(sourceFrontmatter, this.settings.locationProperty));
		if (!point) return;
		const pair = locationPair(point);
		await this.app.vault.process(created, (data) => ensureQuotedLocationList(
			data,
			this.settings.locationProperty,
			pair,
			this.settings.addressProperty,
		));
	}

	private friendlyError(error: unknown): string {
		if (error instanceof GeocodeRequestError && (error.status === 401 || error.status === 403)) {
			return 'Geoapify rejected the API key. Check RV Locator settings.';
		}
		if (error instanceof GeocodeRequestError && error.status === 429) {
			return 'Geoapify rate limit reached. Wait a moment and try again.';
		}
		const raw = error instanceof Error ? error.message : 'Geocoding failed.';
		return redactSecrets(raw, this.settings.geoapifyApiKey) || 'Geocoding failed.';
	}

	private settingsReady(): boolean {
		if (!this.settings.geoapifyApiKey.trim()) {
			new Notice('Add a Geoapify API key in RV Locator settings.');
			return false;
		}
		if (this.settings.addressProperty.trim().toLowerCase() === this.settings.locationProperty.trim().toLowerCase()) {
			new Notice('Address and location property names must be different.');
			return false;
		}
		return true;
	}

	private folderExists(folderPath: string): boolean {
		if (folderPath === '' || folderPath === '/') return true;
		return this.app.vault.getFolderByPath(folderPath) != null;
	}

	private async freshFrontmatter(file: TFile): Promise<Record<string, unknown> | null> {
		try {
			const text = await this.app.vault.read(file);
			return frontmatterFromMarkdown(text);
		} catch {
			return (await this.snapshotAsync(file)).frontmatter;
		}
	}

	private snapshot(file: TFile): NoteSnapshot {
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) return { path: file.path, frontmatter: null };
		return { path: file.path, frontmatter: { ...frontmatter } };
	}

	private async noteSnapshots(files: TFile[]): Promise<NoteSnapshot[]> {
		const notes: NoteSnapshot[] = [];
		for (const file of files) notes.push(await this.snapshotAsync(file));
		return notes;
	}

	private async snapshotAsync(file: TFile): Promise<NoteSnapshot> {
		const cached = this.snapshot(file);
		if (cached.frontmatter) return cached;
		try {
			const text = await this.app.vault.cachedRead(file);
			return { path: file.path, frontmatter: frontmatterFromMarkdown(text) };
		} catch {
			return { path: file.path, frontmatter: null };
		}
	}

	private remember(addresses: string[], results: GeocodeHit[]): void {
		this.geocodeCache = rememberResults(this.geocodeCache, addresses, results);
	}

	private suggestionCalloutType(): string {
		const accent = this.settings.suggestionColor === 'auto' ? readAccentHsl() : null;
		return calloutTypeForChoice(this.settings.suggestionColor, accent);
	}

	private digestKey(): string {
		return JSON.stringify({
			grid: this.settings.availabilityGrid,
			orientation: this.settings.digestOrientation,
			days: this.settings.digestDays,
			thresholds: this.digestThresholds(),
			abbreviate: this.settings.abbreviateDayparts,
			suggestion: this.suggestionCalloutType(),
		});
	}

	private digestThresholds() {
		return {
			trySoftMin: this.settings.digestTrySoftMin,
			avoidSoftMax: this.settings.digestAvoidSoftMax,
			avoidMinTrials: this.settings.digestAvoidMinTrials,
			tryMinHomes: this.settings.digestTryMinHomes,
		};
	}

	private rewriteAllDigests(): Promise<void> {
		const run = this.digestRewrite.then(() => this.rewriteVaultDigests());
		this.digestRewrite = run.catch(() => undefined);
		return run;
	}

	/**
	 * Version bumps do not rewrite notes. Stamp ages and other display-only
	 * text are computed when the note renders. A digest setting the person
	 * changes still rewrites the stored table, because that table lives in
	 * the note.
	 */
	private applyDigestPolish(): Promise<void> {
		return Promise.resolve();
	}

	private async rewriteVaultDigests(collapseLog = false): Promise<void> {
		for (const file of this.liveNotes()) {
			if (this.unloaded) return;
			if (!this.mayBeReturnVisit(file)) continue;
			await this.rewriteDigestFile(file, collapseLog);
			if (collapseLog) await this.polishStatusAndHub(file);
		}
	}

	/** A template or a backup copy. The plugin never writes to either. */
	private isTemplateNote(file: TFile): boolean {
		return TEMPLATE_FOLDER.test(file.path) || isBackupPath(file.path);
	}

	private enqueueDigestRewrite(file: TFile, overrides?: readonly SlotOverride[]): Promise<void> {
		const run = this.digestRewrite.then(() => this.rewriteDigestFile(file, false, overrides));
		this.digestRewrite = run.catch(() => undefined);
		return run;
	}

	/**
	 * Sync, or someone's own template, can write the body after the vault create
	 * event. Poll until Attempt Log is present, then fill the digest.
	 */
	private async watchCreatedDigest(file: TFile): Promise<void> {
		const path = file.path;
		for (let attempt = 0; attempt < 180; attempt += 1) {
			if (this.unloaded) return;
			await new Promise((resolve) => window.setTimeout(resolve, attempt === 0 ? 800 : 1000));
			const current = this.app.vault.getFileByPath(path);
			if (!current || this.isTemplateNote(current)) return;
			let text = '';
			try {
				text = await this.app.vault.cachedRead(current);
			} catch {
				return;
			}
			if (!text.trim() || text.includes('<%')) continue;
			const hasLog = /\[!note\][^\n]*(?:Attempt Log|Log)/i.test(text);
			const hasVisit = /(?:success|\bhome\b|not home|\bmiss\b)/i.test(text);
			if (this.pendingNewRvPath === current.path) {
				void this.openInReadingView(current, true);
				this.armNewRvFocus(current);
			}
			if (hasLog && hasVisit && this.textIsReturnVisit(text)) {
				await this.refreshAttemptDigest(current);
				return;
			}
			if (attempt >= 8) return;
		}
	}

	/**
	 * Every digest write ends here, whatever asked for it. Another note is not
	 * written at all, and a return visit keeps each line the plugin did not write.
	 */
	private async rewriteDigestFile(file: TFile, collapseLog = false, overrides?: readonly SlotOverride[]): Promise<void> {
		if (file.extension !== 'md') return;
		if (this.isTemplateNote(file)) return;
		const current = this.app.vault.getFileByPath(file.path);
		if (!current) return;
		try {
			if (!this.textIsReturnVisit(await this.app.vault.read(current))) return;
			await this.app.vault.process(current, (data) => {
				if (data.includes('<%')) return data;
				if (!this.textIsReturnVisit(data)) return data;
				const info = getFrontMatterInfo(data);
				let next = data.slice(0, info.contentStart) + ensureVisitButtons(ensureDashboardLeadBlank(unfoldDashboard(data.slice(info.contentStart))));
				next = restoreExactVisitClocks(next, frontmatterFromMarkdown(data));
				next = ensureVisitNotesHeading(next);
				if (collapseLog) next = collapseAttemptLog(next);
				const log = readAttemptLog(next);
				const saved = parseSlotOverrides(readProperty(frontmatterFromMarkdown(data), SLOT_OVERRIDE_PROPERTY));
				const digest = suggestReturnDigest({
					buckets: log.buckets,
					entries: log.entries,
					grid: this.settings.availabilityGrid,
					orientation: this.settings.digestOrientation,
					days: this.settings.digestDays,
					thresholds: this.digestThresholds(),
					overrides: overrides ?? saved,
					abbreviate: this.settings.abbreviateDayparts,
				});
				const rewritten = upsertAttemptDigest(next, digest, {
					collapse: collapseLog,
					suggestionType: this.suggestionCalloutType(),
				});
				return rewritten ?? next;
			});
		} catch {
			return;
		}
	}

	private async applySnooze(path: string, choice: SnoozeChoice | SnoozeWrite | 'clear'): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return;
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const data = frontmatter as Record<string, unknown>;
			if (choice === 'clear') {
				removeProperty(data, URGENCY_SNOOZE_PROPERTY);
				removeProperty(data, SNOOZE_START_PROPERTY);
				removeProperty(data, SNOOZE_LABEL_PROPERTY);
			} else if (typeof choice === 'string') {
				const now = new Date();
				assignProperty(data, URGENCY_SNOOZE_PROPERTY, formatSnoozeUntil(choice, now));
				assignProperty(data, SNOOZE_START_PROPERTY, formatSnoozeStart(now));
				removeProperty(data, SNOOZE_LABEL_PROPERTY);
			} else {
				assignProperty(data, URGENCY_SNOOZE_PROPERTY, choice.until);
				assignProperty(data, SNOOZE_START_PROPERTY, choice.start);
				if (choice.label) assignProperty(data, SNOOZE_LABEL_PROPERTY, choice.label);
				else removeProperty(data, SNOOZE_LABEL_PROPERTY);
			}
			this.pinFrontmatter(file.path, data);
			this.rememberHeadPin(file.path, data);
		});
		this.scheduleOpenNoteRepaint();
		for (const callback of this.viewRefreshers) callback();
	}

	private async maybeNudgePriority(file: TFile, outcome?: VisitOutcome): Promise<void> {
		const text = await this.app.vault.read(file);
		const frontmatter = frontmatterFromMarkdown(text);
		const successful = finiteVisitCount(readProperty(frontmatter, 'Successful Visits'));
		const resolved = outcome ?? outcomeFromAttemptLog(text);
		if (!shouldNudgePriority(resolved, successful, this.settings.priorityNudgeEvery)) return;
		const current = finiteVisitCount(readProperty(frontmatter, 'Priority'));
		const priority = current == null ? this.settings.defaultNewRvPriority : Math.max(0, Math.min(5, Math.round(current)));
		const next = await new Promise<number | null>((resolve) => {
			const modal = new PriorityNudgeModal(this.app, priority, (value) => resolve(value));
			modal.buttonAccent = this.buttonAccent(file.path);
			const previous = modal.onClose.bind(modal);
			modal.onClose = () => {
				previous();
				resolve(null);
			};
			modal.open();
		});
		if (next == null || next === priority) return;
		await this.writePriority(file, next);
	}

	private async loadPluginData(): Promise<void> {
		const data = await this.loadData() as StoredPluginData | null;
		this.settings = mergeSettings(data?.settings);
		this.campaign = sanitizeCampaign(data?.campaign);
		this.nearbySort = loadNearbySort(data?.nearbySort, data?.nearbySortDefault);
		this.geocodeCache = sanitizeCache(data?.geocodeCache);
		this.digestPolish = data?.digestPolish === DIGEST_POLISH_VERSION ? DIGEST_POLISH_VERSION : 0;
		this.accentGate.markApplied(typeof data?.suggestionTypeApplied === 'string' ? data.suggestionTypeApplied : '');
	}

	private async writeMigrations(snapshots: readonly NoteSnapshot[]): Promise<{ visits: number; cities: number }> {
		let visits = 0;
		let cities = 0;
		for (const note of snapshots) {
			if (this.bulkAborted) break;
			if (!note.frontmatter) continue;
			const probe = { ...note.frontmatter };
			const visit = fillSuccessfulVisits(probe);
			const city = fillCity(probe, this.settings.addressProperty, this.settings.locationProperty);
			if (!visit && !city) continue;
			const file = this.app.vault.getFileByPath(note.path);
			if (!file) continue;
			await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
				const data = frontmatter as Record<string, unknown>;
				if (visit) fillSuccessfulVisits(data);
				if (city) fillCity(data, this.settings.addressProperty, this.settings.locationProperty);
			});
			if (visit) visits += 1;
			if (city) cities += 1;
		}
		return { visits, cities };
	}

	private persist(): Promise<void> {
		this.persistQueued = this.persistQueued.then(async () => {
			await this.saveData({
				settings: this.settings,
				geocodeCache: this.geocodeCache,
				nearbySort: this.nearbySort,
				nearbySortDefault: NEARBY_SORT_DEFAULT,
				digestPolish: this.digestPolish,
				suggestionTypeApplied: this.accentGate.applied,
				campaign: this.campaign,
			});
		}).catch((error: unknown) => {
			const message = error instanceof Error ? error.message : 'Could not save plugin data.';
			console.error('RV Locator: could not save plugin data.', redactSecrets(message, this.settings.geoapifyApiKey));
		});
		return this.persistQueued;
	}
}

function outcomeFromAttemptLog(text: string): VisitOutcome | 'unknown' {
	const entries = readAttemptLog(text).entries;
	const last = entries[entries.length - 1];
	if (!last) return 'unknown';
	return last.home ? 'home' : 'miss';
}

function finiteVisitCount(value: unknown): number | null {
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value.trim())) return null;
	const parsed = Number(value.trim());
	return Number.isFinite(parsed) ? parsed : null;
}

function textProperty(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	if (Array.isArray(value)) return value.filter((item) => typeof item === 'string' && item.trim()).join(' · ');
	return '';
}

function propertyDays(value: unknown): number | null {
	const raw = dateTextFromUnknown(value);
	return raw ? calendarDaysSince(raw) : null;
}

interface VisitPaint {
	attempted: unknown;
	spoke: unknown;
	studied: unknown;
	met: unknown;
	publications: unknown;
	media: unknown;
	lessons: unknown;
	taken: unknown;
	visits: unknown;
	successful: unknown;
}

function visitPaintRecord(paint: VisitPaint): Record<string, unknown> {
	return {
		'Last Attempted': paint.attempted,
		'Last Spoke': paint.spoke,
		'Last Studied': paint.studied,
		Met: paint.met,
		'Left Publications': paint.publications,
		'Shared Media': paint.media,
		'Lessons Studied': paint.lessons,
		Taken: paint.taken,
		Visits: paint.visits,
		'Successful Visits': paint.successful,
	};
}

function pinnedText(value: unknown): string {
	if (value == null) return '';
	if (Array.isArray(value)) return value.map((item) => pinnedText(item)).join('\u0000');
	if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
	return String(value).trim();
}

function samePinned(cached: unknown, painted: unknown): boolean {
	return pinnedText(cached) === pinnedText(painted);
}

function lessonList(value: unknown): string[] {
	const source = Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
	const names: string[] = [];
	for (const item of source) {
		if (typeof item !== 'string') continue;
		const text = item.trim();
		if (text) names.push(text);
	}
	return names;
}

function driveDateRows(frontmatter: { [key: string]: unknown } | undefined): { icon: string; dow: string; time: string; rest: string; days: string }[] {
	const specs: readonly [string, string][] = [
		['book-marked', 'Last Studied'],
		['message-circle', 'Last Spoke'],
		['clock', 'Last Attempted'],
		['home', 'Met'],
	];
	const rows: { icon: string; dow: string; time: string; rest: string; days: string }[] = [];
	for (const [icon, name] of specs) {
		const value = readProperty(frontmatter, name);
		const raw = value instanceof Date ? value.toISOString() : typeof value === 'string' ? value : '';
		if (!raw.trim()) continue;
		const display = formatDriveDate(raw);
		if (display.empty) continue;
		const days = calendarDaysSince(raw);
		rows.push({
			icon,
			dow: display.dow ?? '',
			time: display.time ?? '',
			rest: display.rest ?? '',
			days: days == null ? '' : formatGlanceableCounter(days),
		});
	}
	return rows;
}

function counterText(value: unknown): string {
	const raw = value instanceof Date ? value.toISOString() : typeof value === 'string' ? value : '';
	const days = raw ? calendarDaysSince(raw) : null;
	return days == null ? '' : formatGlanceableCounter(days);
}

function locationCopyNames(settings: RVLocatorSettings): string[] {
	const names = [
		'City',
		settings.mapLinkProperty,
	];
	const address = settings.addressProperty.trim().toLowerCase();
	const location = settings.locationProperty.trim().toLowerCase();
	const seen = new Set<string>();
	const out: string[] = [];
	for (const name of names) {
		const trimmed = name.trim();
		const key = trimmed.toLowerCase();
		if (!trimmed || key === address || key === location || seen.has(key)) continue;
		seen.add(key);
		out.push(trimmed);
	}
	return out;
}

function hubLabelList(value: unknown): string {
	const source = Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
	return source.map((item) => hubLabel(item)).join('\n');
}
