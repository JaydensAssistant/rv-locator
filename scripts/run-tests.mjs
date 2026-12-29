import esbuild from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

mkdirSync('tests-dist', { recursive: true });

// Every tests/*.test.ts file runs. A new file does not have to be listed.
const tests = readdirSync('tests').filter((name) => name.endsWith('.test.ts')).map((name) => name.slice(0, -'.test.ts'.length));

await esbuild.build({
	entryPoints: tests.map((name) => `tests/${name}.test.ts`),
	bundle: true,
	format: 'cjs',
	platform: 'node',
	outdir: 'tests-dist',
	entryNames: '[name]',
	outExtension: { '.js': '.cjs' },
	external: ['node:test', 'node:assert/strict', 'node:fs', 'node:path', 'node:child_process', 'jsdom'],
	alias: {
		obsidian: path.join(process.cwd(), 'tests/obsidian-stub.ts'),
	},
	logLevel: 'warning',
});

const result = spawnSync(process.execPath, ['--test', '--experimental-test-isolation=process', ...tests.map((name) => `tests-dist/${name}.test.cjs`)], {
	stdio: 'inherit',
});

process.exit(result.status ?? 1);
