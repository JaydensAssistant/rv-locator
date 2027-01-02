import { Setting } from 'obsidian';
import { normalizeCountyList } from './home-base';
import { mountAlwaysChevron } from './suggest-field';
import { canonicalUsCounty, countySections, countyStorageKey } from './us-county-index';

export interface CountyListHost {
	read: () => readonly string[];
	write: (next: string[]) => void;
}

/** The list with one more county, or the same list when the text is blank or already there. */
export function withCounty(list: readonly string[], raw: string): string[] {
	const name = raw.replace(/\s+/g, ' ').trim();
	if (!name || name.includes('\u0000')) return [...list];
	return normalizeCountyList([...list, name]);
}

/** A tap in the open list. A county that is already there comes out. */
export function toggleCounty(list: readonly string[], raw: string): string[] {
	const key = countyStorageKey(canonicalUsCounty(raw) ?? raw);
	const rest = list.filter((name) => countyStorageKey(canonicalUsCounty(name) ?? name) !== key);
	return rest.length < list.length ? rest : withCounty(list, raw);
}

/** The closed field: the first county picked, and +N for the others. The state and +N are never cut. */
export function closedCounties(list: readonly string[]): { text: string; suffix: string; count: string } {
	const first = list[0]?.trim() ?? '';
	const name = canonicalUsCounty(first) ?? first;
	const parts = /^(.*\S)\s*,\s*([A-Za-z]{2})$/.exec(name);
	return {
		text: parts ? `${parts[1] ?? ''},` : name,
		suffix: parts?.[2] ?? '',
		count: list.length > 1 ? `+${list.length - 1}` : '',
	};
}

/**
 * Home counties, as one field like literature and media. Closed, it reads the first county and +N.
 * Open, the picked ones are checked on top and every state follows. Settings and the setup guide
 * share it. The guide has its own label above, so it leaves the row's name out.
 */
export function renderCountyList(containerEl: HTMLElement, host: CountyListHost, options: { named?: boolean } = {}): void {
	const setting = new Setting(containerEl).setClass('rv-list-add').setClass('rv-county-field');
	if (options.named === false) setting.setClass('is-unnamed');
	else setting.setName('Counties');
	setting.addText((text) => {
		const input = text.inputEl;
		input.setAttribute('aria-label', 'Home counties');
		/** True while the field holds a search. Otherwise it holds the first county's name. */
		let searching = false;
		/** Obsidian's phone app blurs the field on Return before this row hears the key. The text is kept until then. */
		let dropped = '';
		const refresh = (): void => {
			const view = input.ownerDocument.defaultView;
			if (view) input.dispatchEvent(new view.Event('rv-closed-refresh'));
		};
		const search = (): void => {
			if (searching) return;
			searching = true;
			text.setPlaceholder(host.read().length > 0 ? 'Add another…' : 'Start typing a county');
			text.setValue('');
			refresh();
		};
		/** Half-typed text goes. Only a tap or the return key saves. */
		const settle = (): void => {
			searching = false;
			const { text: name, suffix } = closedCounties(host.read());
			text.setPlaceholder('Start typing a county');
			text.setValue(suffix ? `${name} ${suffix}` : name);
			refresh();
		};
		const open = (): boolean => setting.controlEl.querySelector('.rv-suggest-panel:not([hidden])') != null;
		mountAlwaysChevron(
			input,
			() => [],
			(value) => { host.write(toggleCounty(host.read(), value)); },
			() => closedCounties(host.read()),
			undefined,
			{
				sections: () => countySections(host.read(), searching ? input.value : ''),
				onOpen: search,
				onClose: () => {
					// The chevron can hold the focus too. A closed field has no ring.
					const active = input.ownerDocument.activeElement as HTMLElement | null;
					if (setting.controlEl.contains(active)) active?.blur();
					if (searching) settle();
				},
			},
		);
		input.addEventListener('focus', search);
		// With the list still open, as when only the phone keyboard goes down, the search stays until the list closes.
		input.addEventListener('blur', () => {
			if (open() || !searching) return;
			dropped = input.value;
			window.setTimeout(() => { dropped = ''; }, 0);
			settle();
		});
		input.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter' || (!searching && !dropped)) return;
			event.preventDefault();
			host.write(withCounty(host.read(), searching ? input.value : dropped));
			dropped = '';
			input.dispatchEvent(new CustomEvent('rv-suggest-close'));
			settle();
			input.blur();
		});
		settle();
		// The first sort of every county is the slow part of a first open. Do it before the tap.
		window.setTimeout(() => { countySections([]); }, 50);
	});
}
