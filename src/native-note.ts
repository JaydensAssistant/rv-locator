import { googleMapsAddressLink } from './address';
import { companionFrontmatterBlock, formatStoredCompanion } from './companions';
import { formatExactVisitStamp, stampAgeMarkup } from './dates';
import { appendMetDateToFilename, rvNoteTitleFromIdentity } from './note-name';
import { formatFrontmatterDateTime } from './visit-log';

/** What a new note needs from the New RV sheet. */
export interface NativeRvDraft {
	gender: string;
	name: string;
	address: string;
	companion: string;
	priority: number;
}

/** What each note button runs. */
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

/** `Ada on Oak Ln 2026-10-01 1632`. The stamp is hidden wherever a name is shown. */
export function nativeRvTitle(draft: NativeRvDraft, now: Date): string {
	const title = rvNoteTitleFromIdentity(draft.name, draft.gender, oneLine(draft.address));
	return appendMetDateToFilename(title, formatFrontmatterDateTime(now));
}

/**
 * A new return visit note. The plugin draws the hub row, address, buttons, and
 * Visit Facts from the properties, so the text only marks where they go. The
 * `BUTTON[…]` line and the `INPUT[textArea:…]` line keep the spelling older
 * notes have, because the visit reader finds both kinds of note by them.
 */
export function nativeRvNote(draft: NativeRvDraft, now: Date): string {
	const address = oneLine(draft.address);
	const created = formatFrontmatterDateTime(now);
	const stamp = formatExactVisitStamp(now);
	const companion = formatStoredCompanion(draft.companion);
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

> [!quote] RV Dashboard
>**Hub:**
>**Address:** [🗺️](${googleMapsAddressLink(address)})
> 
> \`BUTTON[${ids.join(', ')}]\`
>
> > [!rv]- Visit Facts
> > RV Locator shows status, dates, and visits here from this note’s properties.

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
> >- ${stamp} — success${companion ? ` with ${companion}` : ''}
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
