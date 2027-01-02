/** Share of the travel a range has covered, 0 to 1. */
export function sliderFillRatio(value: number, min: number, max: number): number {
	if (!(max > min) || !Number.isFinite(value)) return 0;
	return Math.max(0, Math.min(1, (value - min) / (max - min)));
}

/**
 * Publish the fill the modal slider rule in styles.css reads. Obsidian 1.15 sets
 * the same variable on its own Setting sliders. A plain range input, and a
 * Setting slider on an older Obsidian, has none until this runs. Call it after
 * every value set from code, since those fire no input event.
 */
export function paintSliderFill(slider: HTMLInputElement): void {
	const ratio = sliderFillRatio(Number(slider.value), Number(slider.min || 0), Number(slider.max || 100));
	slider.style.setProperty('--slider-fill-ratio', String(ratio));
}

/** Paint now and on every move of the thumb. */
export function trackSliderFill(slider: HTMLInputElement): void {
	slider.addEventListener('input', () => { paintSliderFill(slider); });
	paintSliderFill(slider);
}
