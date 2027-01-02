import { Setting } from 'obsidian';
import {
	DAYPARTS,
	DEFAULT_AVOID_MIN_TRIALS,
	DEFAULT_AVOID_SOFT_MAX,
	DEFAULT_TRY_MIN_HOMES,
	DEFAULT_TRY_SOFT_MIN,
	daypartSettingLabel,
	daypartTitle,
	weekdayShort,
	type AvailabilityLevel,
	type Daypart,
} from './schedule';
import {
	suggesterSvg,
	urgencyLadderSvg,
	urgencyRampSvg,
} from './settings-graphs';
import {
	DEFAULT_PRIORITY_NUDGE_EVERY,
	DEFAULT_URGENCY_THRESHOLD_DAYS,
	type PriorityBand,
	type RVLocatorSettings,
} from './types';

export interface ScoringHost {
	settings: RVLocatorSettings;
	saveSettings(): Promise<void>;
}

const PRIORITY_BANDS: readonly PriorityBand[] = [5, 4, 3, 2, 1];

export function renderDensitySettings(containerEl: HTMLElement, plugin: ScoringHost): void {
	sliderSetting(containerEl, 'General scale', 'The size of everything on a card: text, icons, and circles together. 1 is the usual size.', plugin.settings.glancableFontScale, 0.5, 2.5, 0.05, async (value) => {
		plugin.settings.glancableFontScale = value;
		await plugin.saveSettings();
	});
	sliderSetting(
		containerEl,
		'Cards side by side',
		'How many cards sit next to each other. 0 picks one or two by the width of the screen. 2 to 8 shrinks the cards to fit that many.',
		plugin.settings.glancableFitCount,
		0,
		8,
		1,
		async (value) => {
			plugin.settings.glancableFitCount = value;
			await plugin.saveSettings();
		},
	);
}

export function renderPriorityNudge(containerEl: HTMLElement, plugin: ScoringHost): void {
	sliderSetting(
		containerEl,
		'Priority check',
		`How many home visits pass before you are asked to lower, keep, or raise the priority. Not home does not count. Default ${DEFAULT_PRIORITY_NUDGE_EVERY}.`,
		plugin.settings.priorityNudgeEvery,
		1,
		20,
		1,
		async (value) => {
			plugin.settings.priorityNudgeEvery = value;
			await plugin.saveSettings();
		},
	);
}

export function renderUrgencySettings(containerEl: HTMLElement, plugin: ScoringHost): void {
	containerEl.createEl('p', {
		cls: 'setting-item-description',
		text: 'Urgency is days since Last Spoke divided by the priority threshold. It keeps growing past 1. Under 3 days it rises slowly, so priority 5 stays well below 1 around 2 days.',
	});
	const ladder = containerEl.createDiv();
	const ramp = containerEl.createDiv();
	const paint = () => {
		mountSvg(ladder, urgencyLadderSvg(plugin.settings.urgencyThresholdDays));
		mountSvg(ramp, urgencyRampSvg(plugin.settings.urgencyThresholdDays));
	};
	for (const band of PRIORITY_BANDS) {
		sliderSetting(
			containerEl,
			`Priority ${band} reaches 1`,
			`Days. Default ${DEFAULT_URGENCY_THRESHOLD_DAYS[band]}.`,
			plugin.settings.urgencyThresholdDays[band],
			1,
			400,
			1,
			async (value) => {
				plugin.settings.urgencyThresholdDays = { ...plugin.settings.urgencyThresholdDays, [band]: value };
				await plugin.saveSettings();
				paint();
			},
		);
	}
	containerEl.createEl('p', {
		cls: 'setting-item-description',
		text: 'Days until urgency is 1, by priority.',
	});
	containerEl.appendChild(ladder);
	containerEl.createEl('p', {
		cls: 'setting-item-description',
		text: 'The first 3 days. Priority 5 should still be far from 1 at about 2 days.',
	});
	containerEl.appendChild(ramp);
	paint();
	containerEl.createEl('p', {
		cls: 'setting-item-description',
		text: 'Tap the urgency circle on a card to hold urgency at 0 for today, 7 days, or 14 days. Priority 0 stays grey.',
	});
}

export function renderDigestThresholds(containerEl: HTMLElement, plugin: ScoringHost): void {
	containerEl.createEl('p', {
		cls: 'setting-item-description',
		text: 'The Attempt Log suggester sorts each May-go-out daypart, and any daypart that already has an attempt, into Try, Avoid, Unsure, or Untried. A daypart’s home rate is successful visits divided by attempts in that slot.',
	});
	containerEl.createEl('p', {
		cls: 'setting-item-description',
		text: 'Try soft rate is how high that home rate must be before the slot is worth trying again. Try homes is how many of those attempts must have been home first. Avoid soft rate is how low the home rate must be before the slot is worth skipping. Avoid trials is how many attempts that slot needs before Avoid is allowed. Fewer attempts stay Unsure or Untried. These defaults are a baseline you can adapt, not a perfect method.',
	});
	const chart = containerEl.createDiv();
	const paint = () => { mountSvg(chart, suggesterSvg(plugin.settings)); };
	sliderSetting(
		containerEl,
		'Try soft rate',
		`At or above this, with at least the Try homes below. Default ${DEFAULT_TRY_SOFT_MIN}.`,
		plugin.settings.digestTrySoftMin,
		0,
		1,
		0.01,
		async (value) => {
			plugin.settings.digestTrySoftMin = value;
			await plugin.saveSettings();
			paint();
		},
	);
	sliderSetting(
		containerEl,
		'Try homes',
		`Homes required before Try. Default ${DEFAULT_TRY_MIN_HOMES}.`,
		plugin.settings.digestTryMinHomes,
		1,
		10,
		1,
		async (value) => {
			plugin.settings.digestTryMinHomes = value;
			await plugin.saveSettings();
			paint();
		},
	);
	sliderSetting(
		containerEl,
		'Avoid soft rate',
		`At or below this, once Avoid trials is met. Default ${DEFAULT_AVOID_SOFT_MAX}.`,
		plugin.settings.digestAvoidSoftMax,
		0,
		1,
		0.01,
		async (value) => {
			plugin.settings.digestAvoidSoftMax = value;
			await plugin.saveSettings();
			paint();
		},
	);
	sliderSetting(
		containerEl,
		'Avoid trials',
		`Trials required before Avoid. Default ${DEFAULT_AVOID_MIN_TRIALS}.`,
		plugin.settings.digestAvoidMinTrials,
		1,
		12,
		1,
		async (value) => {
			plugin.settings.digestAvoidMinTrials = value;
			await plugin.saveSettings();
			paint();
		},
	);
	containerEl.appendChild(chart);
	paint();
}

export function paintMayGoOutGrid(
	containerEl: HTMLElement,
	read: () => RVLocatorSettings['availabilityGrid'],
	write: (key: string, level: AvailabilityLevel) => void,
): void {
	const grid = containerEl.createDiv('rv-locator-availability');
	grid.createDiv({ text: '' });
	for (const daypart of DAYPARTS) {
		grid.createDiv({
			cls: 'rv-locator-availability-head',
			text: daypartTitle(daypart),
			attr: { title: daypartSettingLabel(daypart) },
		});
	}
	for (let weekday = 0; weekday < 7; weekday += 1) {
		grid.createDiv({ cls: 'rv-locator-availability-day', text: weekdayShort(weekday) });
		for (const daypart of DAYPARTS) paintCell(grid, weekday, daypart, read, write);
	}
}

export function explainMayGoOut(containerEl: HTMLElement): void {
	containerEl.createEl('p', {
		cls: 'setting-item-description',
		text: 'Morning is before 12pm, afternoon is 12pm to 4:29pm, and evening is after 4:30pm. Grey is off. Green is may go out. Click a cell to switch. The Attempt Log table counts homes and trials for these dayparts only.',
	});
}

function paintCell(
	grid: HTMLElement,
	weekday: number,
	daypart: Daypart,
	read: () => RVLocatorSettings['availabilityGrid'],
	write: (key: string, level: AvailabilityLevel) => void,
): void {
	const key = `${weekday}:${daypart}`;
	const button = grid.createEl('button', { attr: { type: 'button' } });
	const paint = () => {
		const level: AvailabilityLevel = read()[key] === 'may' ? 'may' : 'off';
		button.className = `rv-may-cell is-${level}`;
		button.textContent = level === 'may' ? 'May go out' : 'Off';
		button.setAttribute('aria-pressed', level === 'may' ? 'true' : 'false');
		button.setAttribute('aria-label', `${weekdayShort(weekday)} ${daypartSettingLabel(daypart)}`);
	};
	paint();
	button.addEventListener('click', () => {
		const next: AvailabilityLevel = read()[key] === 'may' ? 'off' : 'may';
		write(key, next);
		paint();
	});
}

export function mountSvg(host: HTMLElement, svg: string): void {
	host.empty();
	host.addClass('rv-locator-graph');
	if (!svg) {
		host.hide();
		return;
	}
	host.show();
	const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
	const node = doc.documentElement;
	if (node.localName !== 'svg') return;
	host.appendChild(node);
}

function sliderSetting(
	containerEl: HTMLElement,
	name: string,
	desc: string,
	current: number,
	min: number,
	max: number,
	step: number,
	write: (value: number) => Promise<void>,
): void {
	new Setting(containerEl)
		.setName(name)
		.setDesc(desc)
		.addSlider((slider) => {
			slider.setLimits(min, max, step);
			slider.setValue(current);
			slider.setDynamicTooltip();
			slider.onChange((value) => { void write(value); });
		});
}
