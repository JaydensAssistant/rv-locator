// Launches the real Obsidian desktop app on a disposable vault and drives it over CDP.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Replaces the device position with a counted one. The mode is read on every call. */
function geoSpy() {
	const calls = [];
	window.__geo = calls;
	const mode = () => window.localStorage.getItem('qa-geo') ?? 'allowed';
	const answer = (kind, ok, bad) => {
		calls.push({ kind, at: Date.now() });
		window.setTimeout(() => {
			if (mode() === 'allowed') ok({ coords: { latitude: 28.8, longitude: -82.5, accuracy: 5 }, timestamp: Date.now() });
			else bad?.({ code: mode() === 'denied' ? 1 : 2, message: mode(), PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
		}, 30);
	};
	const fake = {
		getCurrentPosition: (ok, bad) => { answer('get', ok, bad); },
		watchPosition: (ok, bad) => { answer('watch', ok, bad); return calls.length; },
		clearWatch: () => {},
	};
	Object.defineProperty(Navigator.prototype, 'geolocation', { configurable: true, get: () => fake });
}

export function hashVault(root) {
	const out = {};
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			const rel = path.relative(root, full);
			if (rel === '.obsidian') continue;
			if (entry.isDirectory()) walk(full);
			else out[rel] = createHash('sha256').update(readFileSync(full)).digest('hex');
		}
	};
	walk(root);
	return out;
}

export function diffHashes(before, after) {
	return {
		added: Object.keys(after).filter((key) => !(key in before)),
		removed: Object.keys(before).filter((key) => !(key in after)),
		changed: Object.keys(before).filter((key) => key in after && before[key] !== after[key]),
	};
}

export async function launch({ binary, vault, profile, port = 9461, geo = 'allowed', phone = false }) {
	rmSync(profile, { recursive: true, force: true });
	mkdirSync(profile, { recursive: true });
	writeFileSync(path.join(profile, 'obsidian.json'), JSON.stringify({ updateDisabled: true, vaults: { qa: { path: vault, ts: Date.now(), open: true } } }));
	const child = spawn(binary, [
		`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
		'--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--window-size=1600,1000',
	], { stdio: 'ignore', detached: true, env: { ...process.env, DO_NOT_TRACK: '1' } });
	let browser = null;
	for (let i = 0; i < 60 && !browser; i += 1) {
		await wait(500);
		browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
	}
	if (!browser) throw new Error('Obsidian did not open a debugging port');
	const context = browser.contexts()[0];
	let page = null;
	for (let i = 0; i < 60 && !page; i += 1) {
		page = context.pages().find((item) => item.url().startsWith('app://')) ?? null;
		if (!page) await wait(500);
	}
	const errors = [];
	page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
	page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
	await page.addInitScript(geoSpy);
	await page.waitForFunction(() => Boolean(window.app?.appId), null, { timeout: 60_000 });
	await page.evaluate(({ mode, mobile }) => {
		localStorage.setItem(`enable-plugin-${window.app.appId}`, 'true');
		localStorage.setItem('qa-geo', mode);
		if (mobile) localStorage.setItem('EmulateMobile', '1');
	}, { mode: geo, mobile: phone });
	const session = await context.newCDPSession(page);
	const size = async (width, height, mobile) => {
		await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
	};
	await size(phone ? 430 : 1600, phone ? 932 : 1000, phone);
	const driver = {
		page, errors, size,
		/** A reload runs the whole vault and plugin start again, as a cold start does. */
		async reload() {
			await page.reload();
			await page.waitForFunction(() => window.app?.workspace?.layoutReady === true, null, { timeout: 60_000 });
			await page.waitForFunction(() => Boolean(window.app.plugins?.plugins?.['rv-locator']), null, { timeout: 30_000 }).catch(() => {});
			await wait(2500);
		},
		async open(file) {
			await page.evaluate(async (target) => {
				const found = window.app.vault.getAbstractFileByPath(target);
				await window.app.workspace.getLeaf(false).openFile(found);
			}, file);
			await wait(1800);
		},
		geo: () => page.evaluate(() => window.__geo?.length ?? -1),
		geoMode: (mode) => page.evaluate((value) => { localStorage.setItem('qa-geo', value); }, mode),
		active: () => page.evaluate(() => window.app.workspace.getActiveFile()?.path ?? null),
		async close() {
			await browser.close().catch(() => {});
			try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
			await wait(500);
		},
	};
	await driver.reload();
	return driver;
}
