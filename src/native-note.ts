import { googleMapsAddressLink } from './address';
import { companionFrontmatterBlock, formatStoredCompanion } from './companions';
import { formatExactVisitStamp, stampAgeMarkup } from './dates';
import { appendMetDateToFilename, rvNoteTitleFromIdentity, sanitizeNoteName } from './note-name';
import { formatFrontmatterDateTime, VISIT_BUTTON_FACES } from './visit-log';

/** What a new note needs from the New RV sheet. */
export interface NativeRvDraft {
	gender: string;
	name: string;
	address: string;
	companion: string;
	priority: number;
}

/** What each note button runs. Meta Bind runs the same commands when it is on. */
export const VISIT_BUTTON_COMMANDS: Readonly<Record<string, string>> = {
	'rv-log-home': 'log-home',
	'rv-log-miss': 'log-not-home',
	'rv-log-past': 'log-past-visit',
	'rv-log-housemate': 'add-housemate',
	'rv-archive': 'archive-rv',
};

function yamlQuoted(value: string): string {
	return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ').trim();
}

function oneLine(value: string): string {
	return value.replace(/\r?\n/g, ' ').trim();
}

function buttonBlock(id: string): string {
	const face = VISIT_BUTTON_FACES[id];
	return [
		'```meta-bind-button',
		'label: ""',
		`icon: ${face?.icon ?? ''}`,
		`tooltip: ${face?.tooltip ?? ''}`,
		`style: ${id === 'rv-log-home' ? 'primary' : 'default'}`,
		'class: rv-visit-btn',
		`id: ${id}`,
		'hidden: true',
		'actions:',
		'  - type: command',
		`    command: rv-locator:${VISIT_BUTTON_COMMANDS[id] ?? ''}`,
		'```',
	].join('\n');
}

/** `Ada on Oak Ln 2026-10-01 1632`. The stamp follows the filename setting. */
export function nativeRvTitle(draft: NativeRvDraft, now: Date, stampFilename: boolean): string {
	const title = rvNoteTitleFromIdentity(draft.name, draft.gender, oneLine(draft.address));
	return stampFilename ? appendMetDateToFilename(title, formatFrontmatterDateTime(now)) : title;
}

/**
 * The note the New RV template writes, without Templater. The text is the same
 * apart from the Home and Not home actions, which run a command instead of a
 * template file. `title` is the finished note name.
 */
export function nativeRvNote(draft: NativeRvDraft, title: string, now: Date): string {
	const address = oneLine(draft.address);
	const created = formatFrontmatterDateTime(now);
	const stamp = formatExactVisitStamp(now);
	const companion = formatStoredCompanion(draft.companion);
	const who = sanitizeNoteName(draft.name) || title;
	const ids = Object.keys(VISIT_BUTTON_COMMANDS);
	const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	return `---
Address: "${yamlQuoted(address)}"
Status: Active
Gender: "${draft.gender}"
Priority: ${draft.priority}
Met: "${created}"
Last Spoke: "${created}"
Last Attempted: "${created}"
${companionFrontmatterBlock(companion)}
Visits: 1
Successful Visits: 1
Hub:
  - "[[Return Visits Hub]]"
cssclasses:
  - hide-props
  - rv-dashboard
---

${ids.map(buttonBlock).join('\n\n')}

> [!quote] RV Dashboard
>**Hub:** \`INPUT[inlineList:Hub]\`
>**Address:** \`INPUT[text:Address]\` [🗺️](${googleMapsAddressLink(address)})
> 
> \`BUTTON[${ids.join(', ')}]\`
>
> > [!rv]- Visit Facts
> >
> >**Status**
> > \`INPUT[inlineSelect(option(Study), option(Active), option(Inactive)):Status]\`
> >
> >**Priority**
> > \`INPUT[slider(minValue(0), maxValue(5)):Priority]\` \`VIEW[{Priority}]\`
> >
> >**Visits**
> >
> > \`INPUT[number:["Successful Visits"]]\` / \`INPUT[number:Visits]\`
> >
> >**Last Spoke**
> >\`INPUT[dateTime:["Last Spoke"]]\`
> >
> >**Last Attempted**
> >\`INPUT[dateTime:["Last Attempted"]]\`
> >
> >**Met**
> >\`INPUT[dateTime:["Met"]]\`
> >
> >**Taken**
> >\`INPUT[inlineList:Taken]\`

---
### Recent Notes:
##### ${stamp} ${stampAgeMarkup(stamp, now)}
\`INPUT[textArea:sVisit1Notes]\`

---
> [!example] Return Suggestions
> No May-go-out days
>
> > [!note]- Log
> >
> >| | Mor | Aft | Eve |
> >| --- | --- | --- | --- |
${days.map((day) => `> >| ${day} | 0/0 | 0/0 | 0/0 |`).join('\n')}
> >
> >- ${stamp} — success${companion ? ` with ${companion}` : ''} — ${who} — ${address}
`;
}

/**
 * The base a new vault starts with. Membership is the Hub text the notes carry,
 * so it works whether or not a hub note exists.
 */
export const RETURN_VISITS_BASE_BODY = `filters:
  and:
    - Hub.contains(link("Return Visits Hub"))
    - file.folder != "+/Templates"
views:
  - type: rv-locator-nearby-glancable
    name: Return Visits
  - type: table
    name: Active RVs
    filters:
      and:
        - Priority > 0
    order:
      - file.name
      - Priority
      - Last Spoke
      - Met
      - Visits
      - Address
`;
