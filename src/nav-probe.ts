import { setIcon } from 'obsidian';

/**
 * Temporary. A tappable capsule beside the native +, and a readout of the
 * measurements the real selector needs. Phone only, off by default.
 */
export interface NavProbeHost {
	phone(): boolean;
	enabled(): boolean;
	platform(): string;
	version(): string;
}

const BODY_CLASSES = ['is-phone', 'is-mobile', 'has-native-chrome', 'is-floating-nav'] as const;
const CSS_VARS = ['--native-header-inset', '--mobile-toolbar-height', '--safe-area-inset-top', '--safe-area-inset-bottom'] as const;
/** iOS reports the old safe area for a moment after a rotation. */
const SETTLE_MS = 400;

export class NavProbe {
	private root: HTMLElement | null = null;
	private stop: (() => void) | null = null;

	constructor(private readonly host: NavProbeHost, private readonly doc: Document) {}

	/** Match the setting. Safe to call on every settings save. */
	sync(): void {
		if (this.host.phone() && this.host.enabled()) this.mount();
		else this.destroy();
	}

	destroy(): void {
		this.stop?.();
		this.stop = null;
		this.root?.remove();
		this.root = null;
	}

	private mount(): void {
		if (this.root?.isConnected) return;
		this.destroy();
		const { doc } = this;
		const view: Window | null = doc.defaultView;
		if (!view) return;
		const add = (parent: HTMLElement, tag: string, cls: string): HTMLElement => {
			const el = doc.createElement(tag);
			el.className = cls;
			parent.appendChild(el);
			return el;
		};
		const root = add(doc.body, 'div', 'rv-nav-probe');
		this.root = root;
		const insets = add(root, 'div', 'rv-nav-probe-insets');
		const readout = add(root, 'div', 'rv-nav-probe-readout');
		readout.setAttribute('aria-hidden', 'true');

		const capsule = add(root, 'button', 'rv-nav-probe-capsule');
		capsule.setAttribute('type', 'button');
		setIcon(add(capsule, 'span', 'rv-nav-probe-icon'), 'house');
		add(capsule, 'span', 'rv-nav-probe-label').textContent = 'Probe';
		const count = add(capsule, 'span', 'rv-nav-probe-count');
		let taps = 0;
		const paintCount = (): void => {
			count.textContent = String(taps);
			capsule.setAttribute('aria-label', `Probe ${taps}`);
		};
		paintCount();

		const measure = (): void => { readout.textContent = this.read(view, insets, capsule).join('\n'); };
		capsule.addEventListener('click', () => {
			taps += 1;
			paintCount();
			measure();
		});
		let timer = 0;
		const update = (): void => {
			measure();
			view.clearTimeout(timer);
			timer = view.setTimeout(measure, SETTLE_MS);
		};
		const visual = view.visualViewport;
		view.addEventListener('resize', update);
		view.addEventListener('orientationchange', update);
		visual?.addEventListener('resize', update);
		this.stop = () => {
			view.clearTimeout(timer);
			view.removeEventListener('resize', update);
			view.removeEventListener('orientationchange', update);
			visual?.removeEventListener('resize', update);
		};
		update();
	}

	private read(view: Window, insets: HTMLElement, capsule: HTMLElement): string[] {
		const { doc } = this;
		const pad = view.getComputedStyle(insets);
		const body = view.getComputedStyle(doc.body);
		const visual = view.visualViewport;
		const box = (el: Element | null): string => {
			const rect = el?.getBoundingClientRect();
			if (!rect || rect.width === 0) return 'hidden';
			return `x${Math.round(rect.left)} y${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
		};
		return [
			`${this.host.platform()} api ${this.host.version()}`,
			`inner ${view.innerWidth}x${view.innerHeight}`,
			`visual ${visual ? `${Math.round(visual.width)}x${Math.round(visual.height)}` : '-'}`,
			`env T${pad.paddingTop} R${pad.paddingRight}`,
			`    B${pad.paddingBottom} L${pad.paddingLeft}`,
			...CSS_VARS.map((name) => `${name.slice(2)} ${body.getPropertyValue(name).trim() || '-'}`),
			`body ${BODY_CLASSES.filter((name) => doc.body.classList.contains(name)).join(' ') || '-'}`,
			`navbar ${box(doc.querySelector('.mobile-navbar'))}`,
			`capsule ${box(capsule)}`,
		];
	}
}
