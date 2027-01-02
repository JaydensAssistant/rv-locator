import {
	DEFAULT_SETTINGS,
	DEFAULT_URGENCY_THRESHOLD_DAYS,
	type RVLocatorSettings,
} from './types';
import { defaultUrgencyColors } from './urgency-palette';

/** Tabs with a reset button. Lists holds only what someone typed, so it has none. */
export type SettingsTabId = 'everyday' | 'urgency' | 'advanced';

/**
 * Copy one tab's option defaults onto `settings`. A reset puts options back.
 * It never clears what someone entered: the Geoapify key, region, home
 * counties, may-go-out schedule, hub note, new RV folder, and custom entries.
 */
export function resetSettingsTab(settings: RVLocatorSettings, tab: SettingsTabId): RVLocatorSettings {
	const next: RVLocatorSettings = { ...settings };
	if (tab === 'everyday') applyEveryday(next);
	else if (tab === 'urgency') applyUrgency(next);
	else applyAdvanced(next);
	return next;
}

function applyEveryday(next: RVLocatorSettings): void {
	next.distanceUnit = DEFAULT_SETTINGS.distanceUnit;
	next.routeProvider = DEFAULT_SETTINGS.routeProvider;
	next.compactMode = DEFAULT_SETTINGS.compactMode;
	next.glancableFontScale = DEFAULT_SETTINGS.glancableFontScale;
	next.glancableFitCount = DEFAULT_SETTINGS.glancableFitCount;
	next.defaultNewRvPriority = DEFAULT_SETTINGS.defaultNewRvPriority;
	next.priorityNudgeEvery = DEFAULT_SETTINGS.priorityNudgeEvery;
	next.collapseOlderVisits = DEFAULT_SETTINGS.collapseOlderVisits;
	next.visibleVisitCount = DEFAULT_SETTINGS.visibleVisitCount;
}

function applyUrgency(next: RVLocatorSettings): void {
	next.urgencyPalette = DEFAULT_SETTINGS.urgencyPalette;
	next.urgencyCustomColors = defaultUrgencyColors();
	next.urgencyThresholdDays = { ...DEFAULT_URGENCY_THRESHOLD_DAYS };
}

function applyAdvanced(next: RVLocatorSettings): void {
	next.digestTrySoftMin = DEFAULT_SETTINGS.digestTrySoftMin;
	next.digestAvoidSoftMax = DEFAULT_SETTINGS.digestAvoidSoftMax;
	next.digestAvoidMinTrials = DEFAULT_SETTINGS.digestAvoidMinTrials;
	next.digestTryMinHomes = DEFAULT_SETTINGS.digestTryMinHomes;
	next.distanceTest = DEFAULT_SETTINGS.distanceTest;
	next.testLatitude = DEFAULT_SETTINGS.testLatitude;
	next.testLongitude = DEFAULT_SETTINGS.testLongitude;
}
