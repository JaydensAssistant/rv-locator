import { setIcon } from 'obsidian';
import { VISIT_BUTTON_COMMANDS } from './native-note';
import { VISIT_BUTTON_FACES } from './visit-log';

const FENCE = 'code.language-meta-bind-button';
const BUTTON_LINE = /^BUTTON\[([^\]]*)\]$/;

/** The id of a button block this plugin wrote. Someone's own Meta Bind button returns null. */
function ownBlockId(text: string): string | null {
	const id = /^id:[\t ]*(\S+)[\t ]*$/m.exec(text)?.[1] ?? '';
	return id in VISIT_BUTTON_COMMANDS ? id : null;
}

/**
 * Draws the five note buttons, in new notes and in older ones. An older note
 * also has hidden button blocks at the top, which would print as code. They stay
 * in the file and are hidden here. The class names are the ones the styles use.
 */
export function renderNativeVisitButtons(root: HTMLElement, run: (id: string) => void): void {
	root.querySelectorAll(FENCE).forEach((code) => {
		if (!ownBlockId(code.textContent ?? '')) return;
		const block = code.closest('pre');
		block?.classList.add('rv-native-hidden');
	});
	root.querySelectorAll('code').forEach((code) => {
		const ids = BUTTON_LINE.exec((code.textContent ?? '').trim())?.[1]?.split(',').map((id) => id.trim()) ?? [];
		if (ids.length === 0 || !ids.every((id) => id in VISIT_BUTTON_COMMANDS)) return;
		code.empty();
		code.classList.add('mb-button-group', 'mb-button-group-inline');
		for (const id of ids) {
			const face = VISIT_BUTTON_FACES[id];
			if (!face) continue;
			const shell = code.createSpan({ cls: 'mb-button mb-button-inline rv-visit-btn' });
			const button = shell.createEl('button', { cls: 'mb-button-inner', attr: { type: 'button', 'aria-label': face.tooltip } });
			setIcon(button.createDiv('mb-icon-wrapper'), face.icon);
			button.addEventListener('click', (event) => {
				event.preventDefault();
				event.stopPropagation();
				run(id);
			});
		}
	});
}
