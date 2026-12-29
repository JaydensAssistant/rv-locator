// Disposable synthetic vaults. Every person and address here is invented.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const pad = (n) => String(n).padStart(2, '0');
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function daysAgo(days) {
	const date = new Date();
	date.setHours(14, 0, 0, 0);
	date.setDate(date.getDate() - days);
	return date;
}
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00:00`;
const stamp = (d) => `${DOW[d.getDay()]}, 2pm — ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;

/** The device is at 28.8000, -82.5000 in the location-allowed state. */
export const DEVICE = { latitude: 28.8, longitude: -82.5 };

// name, street, spoke days, attempted days, priority, lat, lon, hubs, extra
export const PEOPLE = [
	['Ada Near', '10 Test Oak Ln', 1, 1, 4, 28.801, -82.5, [], ''],
	['Bram Overdue', '22 Sample Pine St', 21, 1, 4, 28.9, -82.5, [], ''],
	['Cleo Far', '333 Mock Cedar Ave', 9, 9, 3, 29.6, -82.5, [], ''],
	['Dov Nowhere', '4 Invented Way', 8, 8, 4, null, null, [], ''],
	['Esme Study', '55 Placeholder Blvd', 5, 5, 5, 28.82, -82.52, [], 'study'],
	['Maximiliana Featherstonehaugh-Wolstenholme the Third', '66666 Extraordinarily Long Fictional Boulevard Northwest', 12, 3, 4, 28.85, -82.45, ['Fictional Cul De Sac Hub'], ''],
];

function noteBody(hidden) {
	const buttons = [
		['rv-log-home', 'door-open', 'Home', 'runTemplaterFile', 'templateFile: Templates/RV Log Home.md'],
		['rv-log-miss', 'door-closed', 'Not home', 'runTemplaterFile', 'templateFile: Templates/RV Log Miss.md'],
		['rv-log-past', 'rotate-ccw-clock', 'Log past visit', 'command', 'command: rv-locator:log-past-visit'],
		['rv-log-housemate', 'user-plus', 'Add a housemate', 'command', 'command: rv-locator:add-housemate'],
		['rv-archive', 'archive', 'Archive', 'command', 'command: rv-locator:archive-rv'],
	];
	if (!hidden) return '';
	return buttons.map(([id, icon, tip, type, action]) => [
		'```meta-bind-button', 'label: ""', `icon: ${icon}`, `tooltip: ${tip}`, 'style: default',
		'class: rv-visit-btn', `id: ${id}`, 'hidden: true', 'actions:', `  - type: ${type}`, `    ${action}`, '```', '',
	].join('\n')).join('\n');
}

export function rvNote([name, street, spoke, tried, priority, lat, lon, hubs, extra]) {
	const spokeDate = daysAgo(spoke);
	const triedDate = daysAgo(tried);
	const study = extra === 'study';
	const front = [
		'---',
		`Address: "${street}, Testville FL 34400"`,
		`Status: ${study ? 'Study' : 'Active'}`,
		'Gender: "Woman"',
		`Priority: ${priority}`,
		`Met: "${iso(daysAgo(spoke + 30))}"`,
		`Last Spoke: "${iso(spokeDate)}"`,
		`Last Attempted: "${iso(triedDate)}"`,
		'Visits: 3',
		'Successful Visits: 2',
		...(lat == null ? [] : [`Location: "${lat}, ${lon}"`, 'City: Testville']),
		...(study ? ['Lessons Studied:', '  - "02 The Bible Gives Hope"', 'Studies: 1', `Last Studied: "${iso(spokeDate)}"`] : []),
		'Hub:',
		'  - "[[Return Visits Hub]]"',
		...hubs.map((hub) => `  - "[[${hub}]]"`),
		'cssclasses:',
		'  - hide-props',
		'  - rv-dashboard',
		'sVisit1Notes: "Invented note text."',
		'---',
		'',
	].join('\n');
	const lesson = study ? ' · «lesson» «02 The Bible Gives Hope» «Intro»–«Outro»' : '';
	return `${front}${noteBody(true)}
> [!quote] RV Dashboard
>**Hub:** \`INPUT[inlineList:Hub]\`
>**Address:** \`INPUT[text:Address]\` [🗺️](https://example.invalid/map)
> 
> \`BUTTON[rv-log-home, rv-log-miss, rv-log-past, rv-log-housemate, rv-archive]\`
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
##### ${stamp(spokeDate)}${lesson} <span class="rv-stamp-ago">${spoke === 1 ? '1 day ago' : `${spoke} days ago`}</span>
\`INPUT[textArea:sVisit1Notes]\`

---
> [!example] Return Suggestions
> No May-go-out days
>
> > [!note]- Log
> >
> >| | Mor | Aft | Eve |
> >| --- | --- | --- | --- |
> >| Sun | 0/0 | 0/0 | 0/0 |
> >| Mon | 0/0 | 0/0 | 0/0 |
> >| Tue | 0/0 | 0/0 | 0/0 |
> >| Wed | 0/0 | 0/0 | 0/0 |
> >| Thu | 0/0 | 0/0 | 0/0 |
> >| Fri | 0/0 | 0/0 | 0/0 |
> >| Sat | 0/0 | 0/0 | 0/0 |
> >
> >- ${stamp(spokeDate)} — success
`;
}

export const BASE = `filters:
  and:
    - Hub.contains(link("Return Visits Hub"))
    - file.folder != "+/Templates"
views:
  - type: rv-locator-nearby-glancable
    name: Return Visits
  - type: table
    name: Active RVs
    order:
      - file.name
      - Priority
      - Last Spoke
`;

export const HUB = `---
cssclasses:
  - wide-base-page
---

# My return visits

Hand-written line that must survive.

![[Return Visits.base]]
`;

function installPlugin(vault, id, from) {
	const dir = path.join(vault, '.obsidian/plugins', id);
	mkdirSync(dir, { recursive: true });
	for (const file of ['main.js', 'manifest.json', 'styles.css']) cpSync(path.join(from, file), path.join(dir, file));
}

/**
 * kind 'fresh': RV Locator alone, nothing hand-made.
 * kind 'jayden': Meta Bind, Templater, the hub note with an embed, the base, RV notes.
 */
export function buildVault({ root, kind, plugin, deps, crowded = 0, data = null, off = [] }) {
	rmSync(root, { recursive: true, force: true });
	mkdirSync(path.join(root, '.obsidian'), { recursive: true });
	const plugins = ['rv-locator'];
	installPlugin(root, 'rv-locator', plugin);
	const put = (file, text) => {
		mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
		writeFileSync(path.join(root, file), text);
	};
	put('Plain note.md', 'A note that has nothing to do with return visits.\n');
	if (kind === 'jayden') {
		plugins.push('obsidian-meta-bind-plugin', 'templater-obsidian');
		installPlugin(root, 'obsidian-meta-bind-plugin', path.join(deps, 'meta'));
		installPlugin(root, 'templater-obsidian', path.join(deps, 'templ'));
		put('.obsidian/plugins/templater-obsidian/data.json', JSON.stringify({ templates_folder: 'Templates', user_scripts_folder: 'Scripts' }));
		const extras = path.join(plugin, 'extras/templater-metabind');
		for (const file of ['New RV.md', 'RV Log Home.md', 'RV Log Miss.md']) { mkdirSync(path.join(root, 'Templates'), { recursive: true }); cpSync(path.join(extras, file), path.join(root, 'Templates', file)); }
		for (const file of ['newRv.js', 'rvLog.js', 'geocodeNewRv.js']) { mkdirSync(path.join(root, 'Scripts'), { recursive: true }); cpSync(path.join(extras, file), path.join(root, 'Scripts', file)); }
		put('Return Visits Hub.md', HUB);
		put('Full page hub.md', '---\ncssclasses:\n  - rv-locator-full-base\n---\n\n![[Return Visits.base]]\n');
		put('Fictional Cul De Sac Hub.md', 'Household hub.\n');
		put('Return Visits.base', BASE);
		put('Inbox.base', 'views:\n  - type: table\n    name: Table\n');
		for (const person of PEOPLE) put(`RVs/${person[0]}.md`, rvNote(person));
		for (let i = 0; i < crowded; i += 1) {
			put(`RVs/Crowd Person ${i}.md`, rvNote([`Crowd Person ${i}`, `${100 + i} Filler St`, i % 40, i % 20, (i % 5) + 1, 28.8 + i / 200, -82.5, [], '']));
		}
	}
	put('.obsidian/community-plugins.json', JSON.stringify(plugins.filter((id) => !off.includes(id))));
	put('.obsidian/app.json', JSON.stringify({ trashOption: 'local', promptDelete: false }));
	put('.obsidian/appearance.json', JSON.stringify({ theme: 'obsidian' }));
	if (data) put('.obsidian/plugins/rv-locator/data.json', JSON.stringify(data));
	return root;
}
