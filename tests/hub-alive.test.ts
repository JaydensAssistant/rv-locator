import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { HubKeeper, type KeeperLeaf, type KeptView } from '../src/hub-keeper';
import type { HubLeaver } from '../src/hub-surface';

/** The parts of Obsidian 1.15's WorkspaceLeaf that an open goes through, in the same order. */
interface OpenState { type: string; state: { file: string; mode?: string; source?: boolean } }

function app() {
	const { document } = new JSDOM('<body><div id="leaf"></div></body>').window;
	const log: string[] = [];
	const made: View[] = [];
	class View implements KeptView {
		containerEl = document.createElement('div');
		file: { path: string } | null = null;
		allowNoFile = false;
		mode = 'preview';
		closed = false;
		resized = 0;
		constructor(private readonly type: string) {
			made.push(this);
			this.containerEl.innerHTML = '<div class="list"><i></i></div>';
		}
		getViewType(): string { return this.type; }
		getState(): Record<string, unknown> { return this.type === 'markdown' ? { file: this.file?.path, mode: this.mode, source: false } : { file: this.file?.path }; }
		onResize(): void { this.resized += 1; }
		async open(parent: HTMLElement): Promise<void> { parent.append(this.containerEl); }
		async close(): Promise<void> { this.containerEl.remove(); this.closed = true; this.file = null; }
	}
	const makers = { getViewCreatorByType: (type: string) => (): View => new View(type) };
	class Leaf {
		view: View | null = null;
		working = false;
		history: unknown[] = [];
		containerEl: HTMLElement;
		constructor() {
			this.containerEl = document.createElement('div');
			document.body.append(this.containerEl);
		}
		getHistoryState(): unknown { return { type: this.view?.getViewType(), state: this.view?.getState() }; }
		async open(next: View | null): Promise<View | null> {
			if (next === this.view) return next;
			if (this.view) await this.view.close();
			this.containerEl.replaceChildren();
			this.view = next;
			await next?.open(this.containerEl);
			return next;
		}
		async setViewState(next: OpenState): Promise<void> {
			if (this.working) return;
			this.working = true;
			try {
				let { view } = this;
				const was = view ? this.getHistoryState() : null;
				if (next.type !== (view?.getViewType() ?? '')) {
					view = makers.getViewCreatorByType(next.type)();
					await this.open(view);
				}
				if (view) {
					view.file = { path: next.state.file };
					if (next.state.mode) view.mode = next.state.mode;
				}
				if (was) this.history.push(was);
			} finally {
				this.working = false;
			}
		}
	}
	const leaves: Leaf[] = [];
	const lists = new Map<View, HubLeaver>();
	const keeper = new HubKeeper({
		makers: () => makers as never,
		hubs: (leaf) => { const hub = lists.get(leaf.view as View); return hub ? [hub] : []; },
		landing: (leaf) => { log.push(`landing ${leaf.view?.file?.path}`); },
		leaves: () => leaves as unknown as KeeperLeaf[],
	});
	const asLeaf = (leaf: Leaf): KeeperLeaf => leaf as unknown as KeeperLeaf;
	const hub = async (path = 'Hub.md', type = 'markdown') => {
		const leaf = new Leaf();
		leaves.push(leaf);
		await leaf.setViewState({ type, state: { file: path } });
		const view = leaf.view as View;
		lists.set(view, {
			holds: () => true,
			leave: () => log.push('leave'),
			rest: () => log.push('rest'),
			back: (touched) => log.push(`back ${[...touched].sort().join(',')}`),
			stayed: () => log.push('stayed'),
		});
		return { leaf, view };
	};
	const away = (leaf: Leaf, file = 'Ann.md', type = 'markdown') => keeper.rest(asLeaf(leaf), () => leaf.setViewState({ type, state: { file } }));
	const home = (leaf: Leaf, file = 'Hub.md', type = 'markdown') => keeper.back(asLeaf(leaf), () => leaf.setViewState(keeper.asLeft({ type, state: { file } })));
	return { document, log, made, leaves, makers, keeper, asLeaf, hub, away, home, Leaf };
}

describe('the hub stays alive while a note is open', () => {
	it('sets the hub aside whole and brings the same view back in the turn of the return', async () => {
		const { keeper, log, hub, away, home, asLeaf, made } = app();
		const { leaf, view } = await hub();
		const list = view.containerEl.querySelector('.list') as HTMLElement;
		list.scrollTop = 740;
		view.mode = 'source';
		await away(leaf);
		const note = leaf.view!;
		assert.notEqual(note, view, 'the note has a view of its own');
		assert.equal(note.file?.path, 'Ann.md');
		assert.deepEqual([view.closed, view.containerEl.isConnected, view.file?.path, keeper.size], [false, false, 'Hub.md', 1]);
		list.scrollTop = 0;
		keeper.touch('Ann.md');
		assert.equal(keeper.canReturn(asLeaf(leaf), 'Hub.md', 'markdown'), true);
		const opened = home(leaf);
		assert.equal(leaf.view, view, 'before anything is awaited, so before a frame');
		assert.equal(view.containerEl.isConnected, true);
		assert.equal(note.containerEl.isConnected, false);
		assert.equal(list.scrollTop, 740);
		await opened;
		assert.deepEqual([note.closed, view.closed, view.mode, keeper.size, made.length], [true, false, 'source', 0, 2]);
		assert.deepEqual(log, ['rest', 'landing Hub.md', 'back Ann.md']);
	});

	it('leaves Obsidian as it was: its members, its history, and what a file-less hub may do', async () => {
		const { hub, away, home, makers } = app();
		const { leaf, view } = await hub();
		const maker = makers.getViewCreatorByType;
		await away(leaf);
		assert.equal(view.allowNoFile, true, 'a deleted hub must not send the tab somewhere');
		await home(leaf);
		assert.deepEqual([view.allowNoFile, view.getViewType(), makers.getViewCreatorByType === maker], [false, 'markdown', true]);
		for (const [thing, names] of [[leaf, ['open', 'getHistoryState']], [view, ['getViewType']]] as const) {
			for (const name of names) assert.equal(Object.prototype.hasOwnProperty.call(thing, name), false, name);
		}
		assert.deepEqual(leaf.history, [
			{ type: 'markdown', state: { file: 'Hub.md', mode: 'preview', source: false } },
			{ type: 'markdown', state: { file: 'Ann.md', mode: 'preview', source: false } },
		], 'the back button reads the real type');
	});

	it('works for a base, and through several notes', async () => {
		const { hub, away, home, keeper, asLeaf } = app();
		const { leaf, view } = await hub('Visits.base', 'bases');
		await away(leaf);
		await leaf.setViewState({ type: 'markdown', state: { file: 'Bob.md' } });
		assert.equal(keeper.canReturn(asLeaf(leaf), 'Visits.base', 'markdown'), false, 'another type is another view');
		assert.equal(keeper.canReturn(asLeaf(leaf), 'Other.base', 'bases'), false);
		await home(leaf, 'Visits.base', 'bases');
		assert.equal(leaf.view, view);
	});

	it('makes no view beyond the notes over 40 returns, and closes every note', async () => {
		const { hub, away, home, keeper, made } = app();
		const { leaf, view } = await hub();
		for (let index = 0; index < 40; index += 1) {
			await away(leaf, `N${index}.md`);
			assert.equal(keeper.size, 1);
			await home(leaf);
			assert.equal(leaf.view, view);
		}
		assert.equal(made.length, 41);
		assert.equal(made.filter((item) => !item.closed).length, 1);
	});

	it('keeps one hub, never two', async () => {
		const { hub, away, keeper } = app();
		const first = await hub('A.md');
		const second = await hub('B.md');
		await away(first.leaf);
		await away(second.leaf);
		assert.deepEqual([first.view.closed, second.view.closed, keeper.size], [true, false, 1]);
	});

	it('closes the hub with its tab, its file, a rebuilt twin, and the plugin', async () => {
		for (const end of ['tab', 'file', 'twin', 'plugin'] as const) {
			const { hub, away, keeper, leaves, asLeaf } = app();
			const { leaf, view } = await hub();
			await away(leaf);
			keeper.sweep();
			assert.equal(keeper.size, 1, 'a tab that is still there keeps it');
			if (end === 'tab') { leaves.length = 0; keeper.sweep(); }
			if (end === 'file') { view.file = null; keeper.sweep(); }
			if (end === 'twin') keeper.replaced(asLeaf(leaf), 'Hub.md');
			if (end === 'plugin') keeper.drop();
			assert.deepEqual([keeper.size, view.closed], [0, true], end);
		}
	});

	it('steps back when Obsidian looks different or is busy, and says the list is leaving', async () => {
		const { hub, keeper, asLeaf, log } = app();
		const { leaf, view } = await hub();
		leaf.working = true;
		assert.equal(keeper.canRest(asLeaf(leaf)), false);
		leaf.working = false;
		view.containerEl.remove();
		assert.equal(keeper.canRest(asLeaf(leaf)), false);
		leaf.containerEl.append(view.containerEl);
		// An Obsidian that fills the view in place never calls leaf.open.
		await keeper.rest(asLeaf(leaf), async () => { view.file = { path: 'Ann.md' }; });
		assert.deepEqual([keeper.size, leaf.view === view, log.at(-1)], [0, true, 'leave']);
		view.file = { path: 'Hub.md' };
		(leaf as { getHistoryState?: unknown }).getHistoryState = undefined;
		assert.equal(keeper.canRest(asLeaf(leaf)), false);
	});

	it('tells the hub when the window changed size while it was away', async () => {
		const { hub, away, home } = app();
		const { leaf, view } = await hub();
		await away(leaf);
		await home(leaf);
		assert.equal(view.resized, 0);
		await away(leaf);
		Object.defineProperty(leaf.containerEl, 'clientWidth', { value: 700 });
		await home(leaf);
		assert.equal(view.resized, 1);
	});

	it('knows which pages belong to the hub that waits', async () => {
		const { hub, away, keeper } = app();
		const { leaf, view } = await hub();
		await away(leaf);
		assert.equal(keeper.holds(view.containerEl.querySelector('i')!), true);
		assert.equal(keeper.holds(leaf.view!.containerEl), false);
	});
});

describe('no picture of the hub', () => {
	it('is gone from the source and the styles', () => {
		const files = [...readdirSync('src').map((name) => `src/${name}`), 'styles.css'];
		for (const file of files) assert.doesNotMatch(readFileSync(file, 'utf8'), /hub-swap|hub-snapshot|cover-held|holdLeafForHubPaint|mountHubSnapshot/, file);
	});

	it('lets go of a note page once it is closed', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		const bind = main.slice(main.indexOf('private bindVisitSurface'), main.indexOf('private installStampMask'));
		assert.doesNotMatch(bind, /this\.register(?:DomEvent)?\(/, 'a cleanup on the plugin holds the page until the plugin unloads');
		assert.match(bind, /page\.isConnected \|\| this\.hubKeeper\.holds\(page\)/);
	});
});
