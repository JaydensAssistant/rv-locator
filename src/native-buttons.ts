import { setIcon } from 'obsidian';
import { VISIT_BUTTON_COMMANDS } from './native-note';
import { OLD_BUTTON_CODE, buttonIdsOf } from './note-marks';
import { VISIT_BUTTON_FACES } from './visit-log';

/** The id of a button block this plugin wrote. Anyone else's returns null. */
function ownBlockId(text: string): string | null {
	const id = /^id:[\t ]*(\S+)[\t ]*$/m.exec(text)?.[1] ?? '';
	return id in VISIT_BUTTON_COMMANDS ? id : null;
}

/**
 * Draws the five note buttons, in new notes and in older ones. An older note
 * also has hidden button blocks at the top, which would print as code. They stay
 * in the file and are hidden here. 
 */
export function renderNativeVisitButtons(root: HTMLElement, run: (id: string) => void): void {
	root.querySelectorAll(OLD_BUTTON_CODE).forEach((code) => {
		if (!ownBlockId(code.textContent ?? '')) return;
		const block = code.closest('pre');
		block?.classList.add('rv-native-hidden');
	});
	root.querySelectorAll('code').forEach((code) => {
		const ids = buttonIdsOf(code.textContent ?? '', Object.keys(VISIT_BUTTON_COMMANDS)) ?? [];
		if (ids.length === 0 || !ids.every((id) => id in VISIT_BUTTON_COMMANDS)) return;
		code.empty();
		code.classList.add('rv-visit-btns');
		for (const id of ids) {
			const face = VISIT_BUTTON_FACES[id];
			if (!face) continue;
			const shell = code.createSpan({ cls: 'rv-visit-btn' });
			const button = shell.createEl('button', { cls: 'rv-visit-btn-face', attr: { type: 'button', 'aria-label': face.tooltip } });
			setIcon(button.createDiv('rv-visit-btn-icon'), face.icon);
			button.addEventListener('click', (event) => {
				event.preventDefault();
				event.stopPropagation();
				run(id);
			});
		}
	});
}
