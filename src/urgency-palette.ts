/** Urgency band colors, low (band 0) to high (band 3). */
export type UrgencyColors = [string, string, string, string];

export const URGENCY_PALETTE_IDS = [
	'default',
	'pastel',
	'color-blind',
	'sunset',
	'cotton-candy',
	'aurora',
	'custom',
] as const;

export type UrgencyPaletteId = (typeof URGENCY_PALETTE_IDS)[number];

export interface UrgencyPalette {
	id: Exclude<UrgencyPaletteId, 'custom'>;
	label: string;
	colors: UrgencyColors;
}

/** Default urgency is a traffic light. */
const DEFAULT_PALETTE: UrgencyPalette = {
	id: 'default',
	label: 'Traffic light',
	colors: ['#1f8a4c', '#f2ae00', '#e06a00', '#d63c3c'],
};

export const URGENCY_PALETTES: readonly UrgencyPalette[] = [
	DEFAULT_PALETTE,
	{ id: 'pastel', label: 'Pastel traffic light', colors: ['#67a980', '#e3b95c', '#d08d58', '#da8484'] },
	{ id: 'color-blind', label: 'Color-blind safe', colors: ['#4f88ff', '#1e998e', '#bd750c', '#ab4f00'] },
	{ id: 'sunset', label: 'Sunset', colors: ['#eda52a', '#c3702a', '#cc4d3c', '#b73d6d'] },
	{ id: 'cotton-candy', label: 'Cotton Candy', colors: ['#0597d1', '#8477ff', '#cd53d3', '#f80a9a'] },
	{ id: 'aurora', label: 'Aurora', colors: ['#049885', '#1781ed', '#5459fd', '#b501d0'] },
];

/**
 * Themes that are no longer offered, and the kept theme whose four colors are
 * nearest. Theme accent is matched from Obsidian's own purple.
 */
const RETIRED_PALETTES: Readonly<Record<string, UrgencyPaletteId>> = {
	purple: 'cotton-candy',
	green: 'pastel',
	blue: 'aurora',
	pink: 'cotton-candy',
	'peach-blossom': 'sunset',
	'lavender-bloom': 'cotton-candy',
	ocean: 'aurora',
	ember: 'sunset',
	accent: 'cotton-candy',
};

export const URGENCY_LEVEL_LABELS: readonly string[] = ['Below 1', '1 to 2', '2 to 3', '3 and up'];

/** Study status pin. */
export const STUDY_STATUS_COLOR = '#4c7dcc';

const HEX = /^#[0-9a-f]{6}$/i;

/** Traffic-light seed. Custom pickers and the default palette both start here. */
export function defaultUrgencyColors(): UrgencyColors {
	return [...DEFAULT_PALETTE.colors];
}

/** Black or white ink so a digit or bang stays readable on an urgency fill. */
export function urgencyInk(color: string): string {
	const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
	if (!hex) {
		const mix = /(\d{1,3})%/.exec(color);
		if (mix && Number(mix[1]) < 55) return '#111111';
		return '#ffffff';
	}
	const value = Number.parseInt(hex[1] ?? '', 16);
	const red = (value >> 16) & 255;
	const green = (value >> 8) & 255;
	const blue = value & 255;
	const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
	return luminance > 0.62 ? '#111111' : '#ffffff';
}

export function sanitizeUrgencyPalette(value: unknown): UrgencyPaletteId {
	if (typeof value !== 'string') return 'default';
	if ((URGENCY_PALETTE_IDS as readonly string[]).includes(value)) return value as UrgencyPaletteId;
	return Object.entries(RETIRED_PALETTES).find(([id]) => id === value)?.[1] ?? 'default';
}

/** Four `#rrggbb` colors. A missing or malformed level falls back to the default for that level. */
export function sanitizeUrgencyColors(value: unknown): UrgencyColors {
	const fallback = defaultUrgencyColors();
	if (!Array.isArray(value)) return fallback;
	return fallback.map((color, index) => {
		const raw: unknown = value[index];
		return typeof raw === 'string' && HEX.test(raw.trim()) ? raw.trim().toLowerCase() : color;
	}) as UrgencyColors;
}

export function urgencyColorsFor(palette: UrgencyPaletteId, custom: UrgencyColors): UrgencyColors {
	if (palette === 'custom') return [...custom];
	return [...paletteById(palette).colors];
}

/** Hub and note chrome use band 0. */
export function hubAccentColor(palette: UrgencyPaletteId, custom: UrgencyColors): string {
	return urgencyColorsFor(palette, custom)[0] || defaultUrgencyColors()[0];
}

/** Colors to seed the custom pickers with. */
export function editableUrgencyColors(palette: UrgencyPaletteId, custom: UrgencyColors): UrgencyColors {
	const colors = urgencyColorsFor(palette, custom);
	return colors.every((color) => HEX.test(color)) ? colors : defaultUrgencyColors();
}

function paletteById(id: Exclude<UrgencyPaletteId, 'custom'>): UrgencyPalette {
	return URGENCY_PALETTES.find((palette) => palette.id === id) ?? DEFAULT_PALETTE;
}
