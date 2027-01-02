import { Modal, Setting, setIcon, type App } from 'obsidian';
import { generalModalAccent, markModalTone, nameWithIcon } from './modal-chrome';
import type RVLocatorPlugin from './main';
import { renderCountyList } from './settings-counties';
import { paintMayGoOutGrid } from './settings-scoring';
import { renderApiKeySetting } from './settings-tab';

export type OnboardingStep = 'welcome' | 'week' | 'area' | 'key' | 'ready';

/** One idea per screen, in order. */
export const ONBOARDING_STEPS: ReadonlyArray<{ id: OnboardingStep; icon: string; title: string; lead: string }> = [
	{ id: 'welcome', icon: 'map-pinned', title: 'Welcome to RV Locator', lead: 'Keep track of the people you visit, and see who to see next.' },
	{ id: 'week', icon: 'calendar-days', title: 'When do you go out?', lead: 'Tap the times you might go. RV Locator suggests return times from these.' },
	{ id: 'area', icon: 'map', title: 'Where do you go?', lead: 'You can change these in Settings.' },
	{ id: 'key', icon: 'key-round', title: 'Turn on address lookup', lead: 'A free Geoapify key puts your return visits on the map. No card is needed.' },
	{ id: 'ready', icon: 'circle-check', title: 'You’re ready', lead: 'Add your first return visit whenever you like.' },
];

/** Geoapify's own steps, from its Getting Started page. */
export const API_KEY_STEPS = ['Sign up or log in at Geoapify MyProjects.', 'Create a project. Any name works.', 'Open the project’s API keys and copy the key.', 'Paste it here.'] as const;

/** First launch only, and not in a vault that already has a key. */
export function shouldOpenOnboarding(seen: boolean, apiKey: string): boolean {
	return !seen && apiKey.trim().length === 0;
}

/** The guide goes on from the area step once there is a home county. */
export function canLeaveStep(step: OnboardingStep, homeCounties: readonly string[]): boolean {
	return step !== 'area' || homeCounties.some((name) => name.trim() !== '');
}

/** The reminder stays down once there is a key, or once someone turned it off. */
export function shouldRemindAboutKey(dismissed: boolean, apiKey: string): boolean {
	return !dismissed && apiKey.trim().length === 0;
}

/** Every choice saves as it is made, so closing early loses nothing. */
export class OnboardingModal extends Modal {
	private at: number;

	constructor(app: App, private plugin: RVLocatorPlugin, start: OnboardingStep, private onClosed: () => void, private onDone: () => void) {
		super(app);
		this.at = Math.max(0, ONBOARDING_STEPS.findIndex((step) => step.id === start));
	}

	onOpen(): void {
		this.modalEl.addClass('rv-locator-modal', 'rv-onboarding');
		markModalTone(this.modalEl, 'general', generalModalAccent(this.plugin.settings));
		this.paint();
	}

	onClose(): void {
		this.contentEl.empty();
		this.onClosed();
	}

	private go(by: number): void {
		this.at = Math.min(ONBOARDING_STEPS.length - 1, Math.max(0, this.at + by));
		this.paint();
	}

	private paint(): void {
		const step = ONBOARDING_STEPS[this.at];
		if (!step) return;
		const { contentEl } = this;
		contentEl.empty();
		const dots = contentEl.createDiv({ cls: 'rv-onboarding-dots', attr: { role: 'img', 'aria-label': `Step ${this.at + 1} of ${ONBOARDING_STEPS.length}` } });
		ONBOARDING_STEPS.forEach((_item, index) => { dots.createSpan({ cls: index <= this.at ? 'is-on' : '' }); });
		const body = contentEl.createDiv('rv-onboarding-body');
		const head = body.createDiv('rv-onboarding-head');
		setIcon(head.createSpan('rv-onboarding-mark'), step.icon);
		head.createEl('h2', { text: step.title });
		head.createEl('p', { text: step.lead });
		if (step.id === 'welcome') this.paintRows(body, [
			['user-plus', 'Add a return visit', 'Name, address, and priority. Each person gets a note.'],
			['door-open', 'Log each visit', 'Tap Home or Not home. The date and time are filled in.'],
			['house', 'Open the hub', 'Everyone in one list and on a map. Color shows who is due.'],
		]);
		else if (step.id === 'week') this.paintWeek(body);
		else if (step.id === 'area') this.paintArea(body);
		else if (step.id === 'key') this.paintKey(body);
		else this.paintRows(body, [
			['plus', 'New', 'Adds a return visit.'],
			['house', 'Hub', 'Opens your list and map.'],
			['settings', 'Settings, RV Locator', 'Change any of this, or open this guide again.'],
		]);
		this.paintActions(contentEl);
	}

	private paintRows(body: HTMLElement, rows: ReadonlyArray<readonly [string, string, string]>): void {
		const list = body.createDiv('rv-onboarding-rows');
		for (const [icon, name, text] of rows) {
			const row = list.createDiv('rv-onboarding-row');
			setIcon(row.createSpan('rv-onboarding-icon'), icon);
			const words = row.createDiv();
			words.createDiv({ cls: 'rv-onboarding-name', text: name });
			words.createDiv({ cls: 'rv-onboarding-text', text });
		}
	}

	private paintWeek(body: HTMLElement): void {
		paintMayGoOutGrid(
			body,
			() => this.plugin.settings.availabilityGrid,
			(key, level) => {
				this.plugin.settings.availabilityGrid = { ...this.plugin.settings.availabilityGrid, [key]: level };
				void this.plugin.saveSettings();
			},
		);
		body.createEl('p', { cls: 'rv-onboarding-note', text: 'Morning is before 12pm. Afternoon is 12pm to 4:29pm. Evening is 4:30pm on.' });
	}

	private paintArea(body: HTMLElement): void {
		const unit = nameWithIcon(new Setting(body), 'ruler', 'Distance unit');
		const pair = unit.controlEl.createDiv('rv-onboarding-pair');
		const buttons = (['miles', 'kilometers'] as const).map((id) => {
			const button = pair.createEl('button', { text: id === 'miles' ? 'Miles' : 'Kilometers', attr: { type: 'button' } });
			button.addEventListener('click', () => {
				this.plugin.settings.distanceUnit = id;
				mark();
				void this.plugin.saveSettings();
			});
			return { id, button };
		});
		const mark = (): void => {
			for (const { id, button } of buttons) {
				const on = this.plugin.settings.distanceUnit === id;
				button.toggleClass('is-on', on);
				button.setAttribute('aria-pressed', on ? 'true' : 'false');
			}
		};
		mark();
		nameWithIcon(new Setting(body), 'map-pin', 'Home counties')
			.setDesc('Add at least one. Address search looks here first, and one certain match is saved without asking you.')
			.setClass('rv-onboarding-label');
		renderCountyList(body, {
			read: () => this.plugin.settings.homeCounties,
			write: (next) => {
				this.plugin.settings.homeCounties = next;
				void this.plugin.saveSettings();
				this.paintActions(this.contentEl);
			},
		}, { named: false });
	}

	private paintKey(body: HTMLElement): void {
		const list = body.createEl('ol', { cls: 'rv-onboarding-steps' });
		for (const text of API_KEY_STEPS) list.createEl('li', { text });
		const link = body.createEl('a', { cls: 'rv-onboarding-link', href: 'https://myprojects.geoapify.com/', attr: { rel: 'noopener', target: '_blank' } });
		setIcon(link.createSpan(), 'external-link');
		link.createSpan({ text: 'Open Geoapify MyProjects' });
		renderApiKeySetting(body, this.plugin, () => { this.paintActions(this.contentEl); });
	}

	private paintActions(contentEl: HTMLElement): void {
		contentEl.querySelector(':scope > .rv-modal-actions')?.remove();
		const step = ONBOARDING_STEPS[this.at];
		const last = this.at === ONBOARDING_STEPS.length - 1;
		const wait = step !== undefined && !canLeaveStep(step.id, this.plugin.settings.homeCounties);
		const skip = step?.id === 'key' && this.plugin.settings.geoapifyApiKey.trim() === '';
		new Setting(contentEl)
			.setClass('rv-modal-actions')
			.addButton((button) => {
				button.setButtonText(this.at === 0 ? 'Not now' : 'Back');
				button.buttonEl.addClass('rv-modal-cancel', 'rv-btn-outline');
				button.onClick(() => { if (this.at === 0) this.close(); else this.go(-1); });
			})
			.addButton((button) => {
				button.setButtonText(last ? 'Done' : this.at === 0 ? 'Get started' : skip ? 'Skip for now' : 'Next');
				button.setCta();
				button.setDisabled(wait);
				button.onClick(() => {
					if (wait) return;
					if (!last) {
						this.go(1);
						return;
					}
					this.onDone();
					this.close();
				});
			});
	}
}
