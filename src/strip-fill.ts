import { Notice } from 'obsidian';
import { nextPresetSort } from './active-layout';
import { paintFilterStrip, paintSortStrip, type StripKind } from './dock-strip';
import {
	nextCampaignListFilter, nextGenderFilter, nextReturnScope, nextSnoozeListFilter,
	type CampaignListFilter, type FilterId, type FilterValues, type GenderFilter, type ReturnScope, type SnoozeListFilter,
} from './status';
import type { NearbySortPreference } from './types';

/** What a strip reads and changes. The plugin, for a hub and for a note alike. */
export interface StripSource {
	settings: { returnScope: ReturnScope; snoozeListFilter: SnoozeListFilter; genderFilter: GenderFilter; campaignListFilter: CampaignListFilter };
	campaignFilterNow?(): CampaignListFilter;
	campaignOn?(): boolean;
	setNearbySort(sort: NearbySortPreference): void;
	setReturnScope(value: ReturnScope): Promise<void>;
	setSnoozeListFilter(value: SnoozeListFilter): Promise<void>;
	setGenderFilter(value: GenderFilter): Promise<void>;
	setCampaignListFilter(value: CampaignListFilter): Promise<void>;
	resetHubFilters(): void;
}

export interface StripPage {
	/** Read at each tap: the strip is made once and the sort goes on changing. */
	sort(): NearbySortPreference;
	/** Something was picked. Draw the strip again. */
	repaint(): void;
	close(): void;
}

export function filterValuesOf(source: StripSource): FilterValues {
	const { settings } = source;
	return {
		status: settings.returnScope,
		campaign: source.campaignFilterNow?.() ?? settings.campaignListFilter,
		snooze: settings.snoozeListFilter,
		gender: settings.genderFilter,
	};
}

/** One tap moves that filter to its next value. False when it can do nothing now. */
export function cycleFilter(source: StripSource, id: FilterId): boolean {
	const { settings } = source;
	if (id === 'status') void source.setReturnScope(nextReturnScope(settings.returnScope));
	else if (id === 'snooze') void source.setSnoozeListFilter(nextSnoozeListFilter(settings.snoozeListFilter));
	else if (id === 'gender') void source.setGenderFilter(nextGenderFilter(settings.genderFilter));
	else if (source.campaignOn?.() === false) {
		new Notice('No campaign is on. Start one with Campaign, then filter by it.');
		return false;
	} else void source.setCampaignListFilter(nextCampaignListFilter(settings.campaignListFilter));
	return true;
}

/** Fill the strip, over a hub or over a note. Returns what scrolls sideways. */
export function fillStrip(bar: HTMLElement, kind: StripKind, source: StripSource, page: StripPage): HTMLElement {
	if (kind === 'sort') {
		return paintSortStrip(bar, page.sort(), {
			pick: (preset) => {
				source.setNearbySort(nextPresetSort(page.sort(), preset));
				page.repaint();
			},
			close: () => { page.close(); },
		});
	}
	paintFilterStrip(bar, filterValuesOf(source), {
		cycle: (id) => { if (cycleFilter(source, id)) page.repaint(); },
		idle: (id) => id === 'campaign' && source.campaignOn?.() === false,
		reset: () => {
			source.resetHubFilters();
			page.repaint();
		},
		close: () => { page.close(); },
	});
	return bar;
}
