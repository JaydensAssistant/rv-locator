import { DEFAULT_RETURN_HUB } from './hub-row';

export interface HubFileRef {
	path: string;
	basename: string;
}

/**
 * The one file RV-279A may trash: the configured hub note.
 * A root file with that name is the hub. A same-named file elsewhere is trashed
 * only when it is marked as the hub note. Never more than one file.
 */
export function selectHubNoteToTrash(
	files: readonly HubFileRef[],
	configuredHub: string,
	isHubNote: (path: string) => boolean,
): string | null {
	const name = (configuredHub.trim() || DEFAULT_RETURN_HUB).replace(/\.md$/i, '');
	const named = files.filter((file) => file.basename === name);
	const marked = named.filter((file) => isHubNote(file.path));
	if (marked.length === 1) return marked[0]?.path ?? null;
	if (marked.length > 1) {
		return marked.find((file) => file.path === `${name}.md`)?.path ?? marked[0]?.path ?? null;
	}
	return named.find((file) => file.path === `${name}.md`)?.path ?? null;
}

export interface HubRetirement {
	trashed: string | null;
	/** True when this run finished and must not be repeated. */
	done: boolean;
}

/**
 * Trash the configured hub note once. `already` skips the work so a note the
 * user recreates later is left alone. The caller supplies the trash (Obsidian's
 * trash API in the plugin).
 *
 * `filesReady` is false while the vault has not listed files yet. An empty list
 * then is not "the hub is gone". `settled` is true only after the metadata cache
 * has resolved, which is when a missing hub is confirmed absent.
 */
export async function retireHubNoteFiles(args: {
	already: boolean;
	configuredHub: string;
	files: readonly HubFileRef[];
	isHubNote: (path: string) => boolean;
	trash: (path: string) => Promise<void>;
	filesReady?: boolean;
	settled?: boolean;
}): Promise<HubRetirement> {
	if (args.already) return { trashed: null, done: true };
	const ready = args.filesReady ?? args.files.length > 0;
	if (!ready) return { trashed: null, done: false };
	const choice = selectHubNoteToTrash(args.files, args.configuredHub, args.isHubNote);
	if (choice) await args.trash(choice);
	if (!choice && !args.settled) return { trashed: null, done: false };
	return { trashed: choice, done: true };
}
