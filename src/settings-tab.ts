import { Modal, Notice, PluginSettingTab, Setting, setIcon, type App } from 'obsidian';
import { GEOAPIFY_ATTRIBUTION, NON_AFFILIATION_NOTICE, OSM_ATTRIBUTION, PRIVACY_FULL, PRIVACY_NOTICE } from './constants';
import { deleteCustom, rememberCustom } from './catalog';
import { generalModalAccent, iconizeModal, markModalTone, nameWithIcon } from './modal-chrome';
import { HubFileSuggestModal } from './hub-suggester';
import { renderCountyList } from './settings-counties';
import { cacheStats, HOME_PAD_DEG, loadTileIndex } from './tile-index';
import type RVLocatorPlugin from './main';
import {
	explainMayGoOut,
	paintMayGoOutGrid,
	renderDensitySettings,
	renderDigestThresholds,
	renderPriorityNudge,
	renderUrgencySettings,
} from './settings-scoring';
import { resetSettingsTab } from './settings-reset';
import { urgencyInk } from './urgency-palette';
import { renderUrgencyPalette } from './urgency-palette-ui';

type SettingsSection = 'everyday' | 'lists' | 'urgency' | 'advanced';

const SETTINGS_SECTIONS: ReadonlyArray<{ id: SettingsSection; label: string; icon: string }> = [
	{ id: 'everyday', label: 'Everyday', icon: 'house' },
	{ id: 'lists', label: 'Lists', icon: 'library' },
	{ id: 'urgency', label: 'Urgency', icon: 'gauge' },
	{ id: 'advanced', label: 'Advanced', icon: 'wrench' },
];

/** The key field. Settings and onboarding share it. */
export function renderApiKeySetting(containerEl: HTMLElement, plugin: RVLocatorPlugin, onSaved?: () => void): void {
	let keyInput: HTMLInputElement | null = null;
	new Setting(containerEl)
		.setName('Geoapify API key')
		.setDesc(createFragment((fragment) => {
			// The setup guide already shows the steps and the link right above.
			if (!onSaved) {
				fragment.appendText('Finds the map location for an address. Get a free key from ');
				fragment.createEl('a', { text: 'Geoapify MyProjects', href: 'https://myprojects.geoapify.com/' });
				fragment.appendText('. ');
			}
			fragment.appendText(PRIVACY_NOTICE);
		}))
		.addText((text) => {
			keyInput = text.inputEl;
			text.inputEl.type = 'password';
			text.setPlaceholder('Paste key');
			text.setValue(plugin.settings.geoapifyApiKey);
			text.onChange(async (value) => {
				plugin.settings.geoapifyApiKey = value.trim();
				onSaved?.();
				await plugin.saveSettings();
			});
		})
		.addExtraButton((button) => {
			button.setIcon('eye');
			button.setTooltip('Show or hide API key');
			button.onClick(() => {
				if (!keyInput) return;
				const hidden = keyInput.type === 'password';
				keyInput.type = hidden ? 'text' : 'password';
				button.setIcon(hidden ? 'eye-off' : 'eye');
			});
		});
}

export class RVLocatorSettingTab extends PluginSettingTab {
	private section: SettingsSection = 'everyday';
	private mountEl: HTMLElement = this.containerEl;

	constructor(app: App, private plugin: RVLocatorPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass('rv-locator-settings');
		this.paintAccent();
		this.paintSectionBar(containerEl);
		const body = containerEl.createDiv('rv-locator-settings-body');
		this.mountEl = body;
		if (this.section === 'everyday') this.paintEveryday(body);
		else if (this.section === 'urgency') this.paintUrgency(body);
		else if (this.section === 'lists') this.paintLists(body);
		else this.paintAdvanced(body);
		if (this.section !== 'lists') this.paintReset(body, this.section);
	}

	private paintSectionBar(containerEl: HTMLElement): void {
		const bar = containerEl.createDiv('rv-locator-settings-tabs');
		for (const section of SETTINGS_SECTIONS) {
			const button = bar.createEl('button', {
				cls: `rv-locator-settings-tab${this.section === section.id ? ' is-active' : ''}`,
				attr: { type: 'button', 'aria-pressed': this.section === section.id ? 'true' : 'false' },
			});
			const icon = button.createSpan('rv-locator-settings-tab-icon');
			setIcon(icon, section.icon);
			button.createSpan({ text: section.label });
			button.addEventListener('click', () => {
				if (this.section === section.id) return;
				this.section = section.id;
				this.display();
			});
		}
	}

	private heading(containerEl: HTMLElement, icon: string, name: string, desc = ''): void {
		const setting = nameWithIcon(new Setting(containerEl), icon, name).setHeading();
		if (desc) setting.setDesc(desc);
	}

	private toggle(containerEl: HTMLElement, name: string, desc: string, read: () => boolean, write: (value: boolean) => void): Setting {
		return new Setting(containerEl).setName(name).setDesc(desc).addToggle((toggle) => {
			toggle.setValue(read());
			toggle.onChange(async (value) => {
				write(value);
				await this.plugin.saveSettings();
			});
		});
	}

	private slider(
		containerEl: HTMLElement,
		name: string,
		desc: string,
		limits: readonly [number, number, number],
		read: () => number,
		write: (value: number) => void,
	): Setting {
		return new Setting(containerEl).setName(name).setDesc(desc).addSlider((slider) => {
			slider.setLimits(...limits);
			slider.setValue(read());
			slider.setDynamicTooltip();
			slider.onChange(async (value) => {
				write(value);
				await this.plugin.saveSettings();
			});
		});
	}

	private choice(
		containerEl: HTMLElement,
		name: string,
		desc: string,
		options: Readonly<Record<string, string>>,
		read: () => string,
		write: (value: string) => void,
	): Setting {
		return new Setting(containerEl).setName(name).setDesc(desc).addDropdown((dropdown) => {
			for (const [id, label] of Object.entries(options)) dropdown.addOption(id, label);
			dropdown.setValue(read());
			dropdown.onChange(async (value) => {
				write(value);
				await this.plugin.saveSettings();
			});
		});
	}

	private paintEveryday(containerEl: HTMLElement): void {
		const settings = this.plugin.settings;
		this.heading(containerEl, 'map-pin', 'Address lookup');
		renderApiKeySetting(containerEl, this.plugin);
		this.choice(
			containerEl,
			'Lookup region',
			'Global is the default and fastest for most people. Choose EU only if you want address lookups sent to Geoapify’s EU servers instead. Outside Europe that can be slower.',
			{ global: 'Global', eu: 'EU' },
			() => settings.geoapifyRegion,
			(value) => { this.plugin.settings.geoapifyRegion = value === 'eu' ? 'eu' : 'global'; },
		);

		this.heading(
			containerEl,
			'map',
			'Home counties',
			'Where you usually work. When an address has one certain match, it is saved without asking. With no counties listed, you confirm every match.',
		);
		renderCountyList(containerEl, {
			read: () => this.plugin.settings.homeCounties,
			write: (next) => {
				this.plugin.settings.homeCounties = next;
				void this.plugin.saveSettings();
			},
		});

		this.heading(containerEl, 'calendar-days', 'May-go-out schedule');
		explainMayGoOut(containerEl);
		paintMayGoOutGrid(
			containerEl,
			() => this.plugin.settings.availabilityGrid,
			(key, level) => {
				this.plugin.settings.availabilityGrid = { ...this.plugin.settings.availabilityGrid, [key]: level };
				void this.plugin.saveSettings();
			},
		);

		this.heading(containerEl, 'house', 'Hub');
		this.hubNoteSetting(containerEl);

		this.heading(containerEl, 'layout-grid', 'Cards and distance');
		this.choice(
			containerEl,
			'Distance unit',
			'Used everywhere a distance is shown.',
			{ miles: 'Miles', kilometers: 'Kilometers' },
			() => settings.distanceUnit,
			(value) => { this.plugin.settings.distanceUnit = value === 'kilometers' ? 'kilometers' : 'miles'; },
		);
		this.choice(
			containerEl,
			'Directions',
			'The app that opens when you tap directions.',
			{ google: 'Google Maps', apple: 'Apple Maps', waze: 'Waze' },
			() => settings.routeProvider,
			(value) => { this.plugin.settings.routeProvider = value === 'apple' || value === 'waze' ? value : 'google'; },
		);
		this.toggle(
			containerEl,
			'Compact mode',
			'Last Spoke, Last Attempted, and Met share one line on each card, as the number of days. Off gives each its own line with the day, time, and date.',
			() => settings.compactMode,
			(value) => { this.plugin.settings.compactMode = value; },
		);
		renderDensitySettings(containerEl, this.plugin);

		this.heading(containerEl, 'notebook-text', 'Visits in a note');
		const visible = (): boolean => this.plugin.settings.collapseOlderVisits;
		this.toggle(
			containerEl,
			'Collapse older visits',
			'Keeps a long note short. Your latest visits stay open, and earlier ones fold under an Older Visits heading that you tap to open. Nothing is deleted. Off leaves every visit open.',
			visible,
			(value) => {
				this.plugin.settings.collapseOlderVisits = value;
				count.settingEl.toggleClass('is-off', !value);
			},
		);
		const count = this.slider(
			containerEl,
			'Visible visit notes',
			'How many of the latest visits stay open before the rest fold away. At 3, you see the last three visits. Used only while Collapse older visits is on.',
			[1, 30, 1],
			() => settings.visibleVisitCount,
			(value) => { this.plugin.settings.visibleVisitCount = value; },
		);
		count.settingEl.toggleClass('is-off', !visible());

		this.heading(containerEl, 'user-plus', 'New return visits');
		this.slider(
			containerEl,
			'Default priority',
			'The priority a new return visit starts with. 5 is the highest.',
			[0, 5, 1],
			() => settings.defaultNewRvPriority,
			(value) => { this.plugin.settings.defaultNewRvPriority = value; },
		);
		renderPriorityNudge(containerEl, this.plugin);
		new Setting(containerEl)
			.setName('Default folder for new RVs')
			.setDesc('Where new notes are saved. Leave it empty to use Obsidian’s own location for new notes.')
			.addText((text) => {
				text.setPlaceholder('Return Visits');
				text.setValue(settings.newRvFolder);
				text.onChange(async (value) => {
					this.plugin.settings.newRvFolder = value;
					await this.plugin.saveSettings();
				});
			});
	}

	private paintLists(containerEl: HTMLElement): void {
		containerEl.createEl('p', {
			cls: 'setting-item-description rv-settings-intro',
			text: 'Titles you can pick when you log a visit. Typing a new one while logging adds it here too. Rename changes every note that uses the title. Delete only stops it being suggested.',
		});
		this.renderCatalog(containerEl, 'book-open', 'Publications', 'publication', 'customPublications');
		this.renderCatalog(containerEl, 'clapperboard', 'Media', 'media title', 'customMedia');
		this.renderCatalog(containerEl, 'graduation-cap', 'Lessons', 'lesson', 'customLessons');
	}

	private renderCatalog(
		containerEl: HTMLElement,
		icon: string,
		label: string,
		single: string,
		key: 'customPublications' | 'customMedia' | 'customLessons',
	): void {
		this.heading(containerEl, icon, label);
		for (const name of this.plugin.settings[key]) {
			new Setting(containerEl)
				.setName(name)
				.setClass('rv-list-row')
				.addButton((button) => {
					button.setButtonText('Rename');
					button.onClick(() => {
						new CatalogRenameModal(this.app, name, (next) => {
							void this.plugin.renameCatalogEntry(key, name, next).then(() => this.display());
						}, generalModalAccent(this.plugin.settings)).open();
					});
				})
				.addButton((button) => {
					button.setButtonText('Delete');
					button.setWarning();
					button.onClick(async () => {
						this.plugin.settings[key] = deleteCustom(this.plugin.settings[key], name);
						await this.plugin.saveSettings();
						this.display();
					});
				});
		}
		let draft = '';
		new Setting(containerEl)
			.setName(`Add a ${single}`)
			.setClass('rv-list-add')
			.addText((text) => {
				text.setPlaceholder('Title');
				text.onChange((value) => { draft = value; });
			})
			.addButton((button) => {
				button.setButtonText('Add');
				button.onClick(async () => {
					const next = rememberCustom(this.plugin.settings[key], draft, []);
					if (next.length === this.plugin.settings[key].length) {
						new Notice('That entry is already in the list.');
						return;
					}
					this.plugin.settings[key] = next;
					await this.plugin.saveSettings();
					this.display();
				});
			});
	}

	private paintReset(containerEl: HTMLElement, section: Exclude<SettingsSection, 'lists'>): void {
		const label = SETTINGS_SECTIONS.find((item) => item.id === section)?.label ?? 'this tab';
		new Setting(containerEl)
			.setName(`Reset ${label}`)
			.setClass('rv-settings-reset')
			.setDesc(section === 'everyday'
				? 'Puts the options on this tab back to how they came. Your API key, region, home counties, schedule, hub note, and new RV folder stay.'
				: 'Puts the options on this tab back to how they came. Other tabs stay as they are.')
			.addButton((button) => {
				button.setButtonText('Reset this tab');
				button.setWarning();
				button.onClick(async () => {
					this.plugin.settings = resetSettingsTab(this.plugin.settings, section);
					await this.plugin.saveSettings();
					this.display();
				});
			});
	}

	/** This page wears the picked theme too, from the moment it is picked. */
	private paintAccent(): void {
		const accent = generalModalAccent(this.plugin.settings);
		this.containerEl.setCssProps({ '--rv-modal-accent': accent, '--rv-modal-ink': urgencyInk(accent) });
	}

	private paintUrgency(containerEl: HTMLElement): void {
		this.heading(containerEl, 'palette', 'Colors');
		renderUrgencyPalette(
			containerEl,
			() => ({ palette: this.plugin.settings.urgencyPalette, custom: this.plugin.settings.urgencyCustomColors }),
			async ({ palette, custom }) => {
				this.plugin.settings.urgencyPalette = palette;
				this.plugin.settings.urgencyCustomColors = custom;
				this.paintAccent();
				await this.plugin.saveSettings();
			},
		);
		this.heading(containerEl, 'gauge', 'How fast urgency grows');
		renderUrgencySettings(containerEl, this.plugin);
	}

	private paintAdvanced(containerEl: HTMLElement): void {
		this.heading(containerEl, 'lightbulb', 'Attempt Log suggester');
		renderDigestThresholds(containerEl, this.plugin);

		this.heading(containerEl, 'map', 'Map and layout');
		const cache = cacheStats(loadTileIndex());
		const formatBytes = (bytes: number): string => bytes < 1024 ? `${bytes} B` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
		new Setting(containerEl)
			.setName('Map tile cache')
			.setDesc(`Map images you have viewed are kept so the map opens faster. Images near your return visits (within ${HOME_PAD_DEG}°, about 25 miles) are kept longest. Stored now: ${cache.total} (${formatBytes(cache.bytes)}), ${cache.home} of them near home.`)
			.addButton((button) => {
				button.setButtonText('Clear map cache');
				button.onClick(() => {
					this.plugin.clearMapCache();
					this.display();
				});
			});
		new Setting(containerEl)
			.setName('Full-width base embed')
			.setDesc('Makes an embedded Return Visits base fill the note, like the base opened on its own. Copy the class, then add it to that note’s cssclasses property.')
			.addButton((button) => {
				button.setButtonText('Copy class');
				button.setTooltip('Copy rv-locator-full-base');
				button.onClick(() => {
					const text = 'rv-locator-full-base';
					const write = navigator.clipboard?.writeText(text);
					if (write && typeof write.then === 'function') {
						void write.then(() => new Notice(`Copied ${text}`));
						return;
					}
					new Notice(text);
				});
			});

		this.heading(containerEl, 'flask-conical', 'Distance testing');
		this.toggle(
			containerEl,
			'Use test coordinates',
			'Distances are measured from the point below instead of where this device is.',
			() => this.plugin.settings.distanceTest,
			(value) => { this.plugin.settings.distanceTest = value; },
		);
		this.coordSetting(
			'Test latitude',
			'Used only while test coordinates are on.',
			'28.54',
			90,
			() => this.plugin.settings.testLatitude,
			(value) => { this.plugin.settings.testLatitude = value; },
		);
		this.coordSetting(
			'Test longitude',
			'Used only while test coordinates are on.',
			'-81.38',
			180,
			() => this.plugin.settings.testLongitude,
			(value) => { this.plugin.settings.testLongitude = value; },
		);

		this.heading(containerEl, 'info', 'About');
		new Setting(containerEl)
			.setName('Setup guide')
			.setDesc('The short tour from the first start: your schedule, distance unit, home counties, and API key.')
			.addButton((button) => {
				button.setButtonText('Open setup guide');
				button.onClick(() => { this.plugin.openOnboarding(); });
			});

		const about = containerEl.createDiv('rv-locator-about');
		about.createEl('p', { cls: 'rv-locator-disclaimer', text: NON_AFFILIATION_NOTICE });
		about.createEl('p', { text: `Map data ${OSM_ATTRIBUTION}` });
		about.createEl('p', { text: GEOAPIFY_ATTRIBUTION });
		for (const [who, what] of PRIVACY_FULL) {
			const line = about.createEl('p');
			line.createEl('strong', { text: who });
			line.appendText(` ${what}`);
		}
		const osm = about.createEl('p');
		const osmLink = osm.createEl('a', {
			text: 'OpenStreetMap copyright',
			href: 'https://www.openstreetmap.org/copyright',
		});
		osmLink.setAttr('rel', 'noopener');
		about.createEl('p', {
			text: 'Lookups use Geoapify’s global endpoint (api.geoapify.com) unless Lookup region is set to EU. Google Maps is only used to build a link. This plugin does not call Nominatim or the Google Geocoding API.',
		});
	}

	/** Empty until someone chooses. Nothing looks for a hub note or suggests one. */
	private hubNoteSetting(containerEl: HTMLElement): void {
		const setting = new Setting(containerEl)
			.setName('Hub note (optional)')
			.setDesc('Hub opens your Return Visits base. Choose a note to open that instead.');
		const picked = this.plugin.settings.hubNotePath;
		if (picked) {
			const state = this.plugin.hubNoteState();
			const name = picked.replace(/\.md$/i, '');
			const line = setting.descEl.createDiv({ cls: 'rv-hub-note-state' });
			line.dataset.state = state;
			line.setText(state === 'missing'
				? `Note not found: ${name}. Hub opens the base.`
				: state === 'no-base'
					? `${name}. This note has no Return Visits base in it.`
					: name);
		}
		const store = async (path: string): Promise<void> => {
			this.plugin.settings.hubNotePath = path;
			await this.plugin.saveSettings();
			this.display();
		};
		setting.addButton((button) => {
			button.setButtonText(picked ? 'Change' : 'Choose note');
			button.onClick(() => {
				new HubFileSuggestModal(this.app, (file) => { void store(file.path); }, generalModalAccent(this.plugin.settings), 'Choose a hub note', 'Find a note').open();
			});
		});
		if (!picked) return;
		setting.addButton((button) => {
			button.setButtonText('Clear');
			button.onClick(() => { void store(''); });
		});
	}

	private coordSetting(
		name: string,
		desc: string,
		placeholder: string,
		limit: number,
		read: () => number,
		write: (value: number) => void,
	): void {
		new Setting(this.mountEl)
			.setName(name)
			.setDesc(desc)
			.addText((text) => {
				text.setPlaceholder(placeholder);
				text.setValue(String(read()));
				text.onChange(async (value) => {
					const trimmed = value.trim();
					if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return;
					const next = Number(trimmed);
					if (!Number.isFinite(next) || Math.abs(next) > limit) return;
					write(next);
					await this.plugin.saveSettings();
				});
			});
	}
}

class CatalogRenameModal extends Modal {
	private nextName: string;

	constructor(app: App, private current: string, private onRename: (next: string) => void, private accent = '') {
		super(app);
		this.nextName = current;
	}

	onOpen(): void {
		this.setTitle('Rename');
		this.modalEl.addClass('rv-locator-modal');
		this.modalEl.addClass('rv-rename-modal');
		markModalTone(this.modalEl, 'general', this.accent);
		new Setting(this.contentEl)
			.setName('Name')
			.addText((text) => {
				text.setValue(this.current);
				text.onChange((value) => { this.nextName = value; });
			});
		new Setting(this.contentEl)
			.setClass('rv-modal-actions')
			.addButton((button) => {
				button.setButtonText('Cancel');
				button.buttonEl?.classList.add('rv-modal-cancel');
				button.onClick(() => this.close());
			})
			.addButton((button) => {
				button.setButtonText('Rename');
				button.setCta();
				button.onClick(() => {
					const next = this.nextName.trim();
					this.close();
					if (next && next.toLowerCase() !== this.current.trim().toLowerCase()) this.onRename(next);
				});
			});
		iconizeModal(this.contentEl);
	}
}
