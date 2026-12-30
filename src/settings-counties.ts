import { Setting } from 'obsidian';
import { normalizeCounty, normalizeCountyList } from './home-base';
import { mountAlwaysChevron } from './suggest-field';
import { isListedUsCounty } from './us-county-index';

export interface CountyListHost {
	read: () => readonly string[];
	write: (next: string[]) => void;
	/** County names for the list under the field. */
	suggest: (query: string) => string[];
	/** Optional lookup while typing. */
	warm?: (query: string) => Promise<void>;
}

/** The list with one more county, or the same list when the text is blank or already there. */
export function withCounty(list: readonly string[], raw: string): string[] {
	const name = raw.replace(/\s+/g, ' ').trim();
	if (!name || name.includes('\u0000')) return [...list];
	return normalizeCountyList([...list, name]);
}

/**
 * Home counties as the settings lists draw them: one row per county with
 * Delete, and the add field under the rows. Settings and onboarding share it.
 */
export function renderCountyList(containerEl: HTMLElement, host: CountyListHost): void {
	const rows = containerEl.createDiv('rv-county-rows');
	const paint = (): void => {
		rows.empty();
		for (const name of host.read()) {
			const known = isListedUsCounty(name);
			const row = new Setting(rows).setName(name).setClass('rv-list-row');
			if (!known) {
				row.setClass('is-invalid');
				row.setDesc('Not a county in the list. Delete it, then pick a suggestion.');
			}
			row.addButton((button) => {
				button.setButtonText('Delete');
				button.setWarning();
				button.buttonEl.setAttribute('aria-label', `Delete ${name}`);
				button.onClick(() => {
					host.write(host.read().filter((line) => normalizeCounty(line) !== normalizeCounty(name)));
					paint();
				});
			});
		}
	};
	paint();
	new Setting(containerEl)
		.setName('Add a county')
		.setClass('rv-list-add')
		.addText((text) => {
			text.setPlaceholder('Start typing a county');
			const commit = (raw: string): void => {
				host.write(withCounty(host.read(), raw));
				text.setValue('');
				paint();
			};
			mountAlwaysChevron(text.inputEl, () => host.suggest(text.inputEl.value), commit);
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key !== 'Enter') return;
				event.preventDefault();
				commit(text.inputEl.value);
			});
			text.inputEl.addEventListener('input', () => { void host.warm?.(text.inputEl.value); });
		});
}
