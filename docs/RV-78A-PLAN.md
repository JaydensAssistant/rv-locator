# RV-78A plan: RV Locator without other plugins

**Closed 2026-12-30: native only.** Jayden decided that RV Locator no longer uses Templater or Meta Bind. The plugin always draws the buttons (item 2), Live Preview shows them (item 1), the template settings are gone (item 3), new notes carry no button blocks (item 5), and extras sync, template rename, and the Templater hooks are deleted (item 6). Item 4, the snippet classes, is still open. The rest of this page is history.

Goal: a fresh vault with only RV Locator enabled can set up, create, open, and log return visits. A vault that runs Templater and Meta Bind keeps working as it does now.

## Where it stands

| Dependency | Used for | Now |
|---|---|---|
| Templater | creating the New RV note | **Done.** `src/native-note.ts`. The template still wins when Templater and the template file are both present |
| Templater | Home and Not home in the note | **Done** for notes the plugin creates, and for any note when Meta Bind is off |
| Meta Bind | the five note buttons | **Done** in reading view, when Meta Bind is off. `src/native-buttons.ts` |
| Meta Bind | hub row, address, Visit Facts, visit note boxes | Already drawn by the plugin |
| Hand-made base | the hub itself | **Done.** Created by setup, by the first native New RV, or by a command. Never overwritten |
| Setup checks | asking for both plugins | **Done.** Neither is required |
| `hide-props`, `wide-base-page`, `rv-dashboard.css` snippets | layout | **Open.** The plugin covers `rv-dashboard`. The other two need checking against a vault that never had them |
| Extras sync from GitHub | templates and scripts | **Open.** Still offered to a vault that runs Templater |

The fresh-vault run in `qa/run.mjs` (`--only fresh`) covers this list on desktop and phone.

## What is left

1. **Live Preview buttons.** With Meta Bind off, the button row shows as code in Live Preview. RV notes open in reading view, so this appears only after switching modes. Add a widget in `src/visit-live-preview.ts`, which already hides the button blocks.
2. **Existing notes under Meta Bind.** Their Home and Not home buttons still run Templater files. If Templater is turned off while Meta Bind stays on, those two buttons stop working. Options: draw the plugin's buttons whenever Templater is off, or always. Existing notes must not be rewritten either way.
3. **Settings copy.** The template and folder settings still speak of Templater. Hide them when it is off.
4. **Snippet classes.** Move `hide-props` and `wide-base-page` behavior into `styles.css` if the fresh vault shows a gap.
5. **Drop the button blocks from new notes.** They are kept so a note still works if someone turns Meta Bind on. Remove them only once the plugin always draws the buttons.
6. **Retire extras sync**, `extras-sync.ts`, `template-rename.ts`, and the Templater hooks in `main.ts`. Do this last, after Jayden's own vault has run without Templater for a while.

## Decision for Jayden

Item 2 decides the order of the rest: should the plugin draw its own buttons even when Meta Bind is on? That would make every vault behave the same, and it is what makes items 5 and 6 safe.
