# RV Locator 1.3.5

Obsidian plugin: Geoapify geocode for return-visit notes + live Nearby Bases views (Vanilla / Glancable). **Never overwrites `Address`.**

`Location` is a YAML list of quoted strings, not bare numbers:

```yaml
Location:
  - "29.0313846"
  - "-82.5209372"
```

Auto-pick (no confirm modal) happens only when Geoapify `rank.confidence` is **1.00**, the hit is in a configured home-base county, and it is the **only** result in that home region. An empty home-county list always asks. A missing confidence never auto-picks. Street-token matching is not used.

Distance stays in memory only.

## Install (desktop)

Copy `manifest.json`, `main.js`, and `styles.css` into `<vault>/.obsidian/plugins/rv-locator/`, enable the plugin, add a Geoapify key in settings. See `docs/SETUP-REAL-HARDWARE-1.1.0.md`.

## Install (iOS)

Prefer desktop install + vault sync. Details: `docs/SETUP-iOS-1.1.0.md`.

## New RV note

The + button asks Man or Woman, an optional name, the address, who came along, and a priority in one sheet. RV Locator writes the note itself and draws its buttons. No other plugin is needed. A blank name titles the note Man on Street or Woman on Street, and the date and time are added to the file name and hidden on screen.

`extras/templater-metabind/` holds the templates and scripts from before 1.4.0. The plugin does not read or download them any more.

## Visits

- **Log past visit** (in-note button, priority badge, or command) asks Home or Not home, the day, the approximate hour, and for a Home who was taken. The `#####` stamp and the Attempt Log line go where they belong by time, and Visits, Successful Visits, Last Attempted, Last Spoke, and Taken are updated. A time later than now is refused.
- Every `#####` stamp and every Attempt Log line has an ellipsis (Reading view) with **Edit visit** and **Delete visit**. Delete removes the stamp, its notes box and notes, the log line, and what that visit added to the counts, dates, and Taken. Met and Met With are never changed. The command *Edit or delete a visit* does the same from a list, including in Live Preview.
- Home bullets record the companion (`— success with Devin`), so a delete or edit can take that name back out of Taken. A name stays on Taken while another visit records it or it is Met With.
- **Archive** (in-note button, priority badge, or command) sets Priority to 0 after a confirmation.
- After Home or a past Home is logged, the note opens (from the card) and the caret is put at the end of the new notes box. On iOS the keyboard may not open, because the focus does not come straight from a tap.
- Visit notes boxes are one line tall when empty, grow while typing up to five lines, then scroll. Each open refits every box to its text.

## Look

- **Urgency colors** (Settings → Urgency) pick a palette for Nearby cards: Traffic light (default), Pastel traffic light, Pastel purple, Pastel green, Pastel blue, Pastel pink, Color-blind safe, Sunset, or Theme accent. A strip beside the dropdown previews the four levels. Each level also has its own color picker, and changing one switches to Custom.
- **Settings** has four parts. Everyday: address lookup, home counties, the may-go-out schedule, distance, cards, and new notes. Lists: your own publications, media, and lessons. Urgency: colors and how fast it grows. Advanced: the Attempt Log suggester, the map cache, distance testing, and About. Reset on a tab never clears the API key or anything you entered.
- On an Attempt Log line, only the calendar date is small. The weekday, the exact time, and the dash stay normal size. On the hour the time stays `4pm`. Log past visit starts at 10am, or at 10am yesterday before 10am.
- **cssclass `rv-hide-note-title`** hides Obsidian’s note title on any note and pulls the content up. RV notes hide that title on their own. **cssclass `rv-hide-statusbar`** on a hub note hides the status bar (backlinks and properties); removing the class brings it back.

## Verify

```bash
shasum -a 256 main.js styles.css manifest.json
# main.js       28fe4ee5e9b9f11854e1825e24a9e38af3bfbe0fd9b60c83bacc47e28f0b5cbb
# styles.css    3760fdda66b943d05e9274682dc2e2173f5f0dbf78e00a1e220125cce6e2dd18
# manifest.json 82646b287f2db542d40567e44215a97ba8d441d79ce2a256acea758c6a41b71c
```

## Attribution

Geocoding uses Geoapify (OpenStreetMap data). Addresses are sent to Geoapify. Powered by Geoapify.

Visit notes follow the shape of [Meta Bind](https://github.com/mProjectsCode/obsidian-meta-bind-plugin) input fields: each box is bound by the key in its own `INPUT[textArea:…]` declaration, Reading view mounts a render child on that element, and Live Preview uses an editor widget for that line. Meta Bind is GPL-3.0. This plugin does not include Meta Bind source; the field is a separate implementation.
