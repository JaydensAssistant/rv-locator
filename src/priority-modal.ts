import { Modal, Setting, type App } from 'obsidian';
import { iconizeModal, markModalTone } from './modal-chrome';
import { trackSliderFill } from './slider-fill';

/** Change priority with a slider. 0 archives. Above 0 on an inactive note restores Active. */
export class PrioritySliderModal extends Modal {
	buttonAccent = '';
	private value: number;

	constructor(
		app: App,
		private displayName: string,
		current: number,
		private onSave: (priority: number) => void,
	) {
		super(app);
		this.value = Math.max(0, Math.min(5, Math.round(current)));
	}

	onOpen(): void {
		this.setTitle(`Priority on “${this.displayName}”`);
		this.modalEl.addClass('rv-locator-modal');
		markModalTone(this.modalEl, 'rv', this.buttonAccent);
		const { contentEl } = this;
		new Setting(contentEl)
			.setName('Priority')
			.setDesc('0 is Inactive. 1 to 5 stays active.')
			.addSlider((slider) => {
				slider.setLimits(0, 5, 1);
				slider.setValue(this.value);
				slider.setDynamicTooltip();
				slider.onChange((value) => {
					this.value = value;
				});
				trackSliderFill(slider.sliderEl);
			});
		new Setting(contentEl)
			.setClass('rv-modal-actions')
			.addButton((button) => {
				button.setButtonText('Cancel');
				button.buttonEl?.classList.add('rv-modal-cancel');
				button.onClick(() => this.close());
			})
			.addButton((button) => {
				button.setButtonText('Save');
				button.setCta();
				button.onClick(() => {
					this.onSave(this.value);
					this.close();
				});
			});
		iconizeModal(contentEl);
	}
}
