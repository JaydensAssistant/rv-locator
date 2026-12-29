# Batch 1 audit, 2026-12-29

Checked in Obsidian 1.13.7 on generated vaults, at 1600px and in 430px phone emulation, dark theme. Starting point `7c17203`. To repeat it, see `qa/README.md`.

## Result

| Item | On `7c17203` | Now |
|---|---|---|
| RV-279 hub links and tab open the base | works | works. A vault with no base opens its hub note, or says the base is missing, and never creates a file |
| RV-279 Sort tab in the base | works | works |
| RV-279A hub note trashed | trashed on the first launch | removed on every route. The hub note survives |
| RV-278B, RV-B109 lesson picker | works, 65 rows, on top of the sheet | works |
| RV-B105 desktop bar | covered 46px of the first cards, and 52px of the map beside a note | fixed |
| RV-B107 phone top gap | works, first card at 15px | works |
| RV-B108 phone bottom strip | works | works |
| RV-B110 urgency | works, note and card both band 3 | works |
| RV-B111 map swipe | works | works, measured by pin movement |
| RV-B112 location | no ask at launch. After Don't Allow, asked again on every open | fixed. A refusal holds for the session |
| RV-B113 action row | works on phone | works |
| Lint | two new errors, described as existing | removed. 239 errors in `src`, the same as main |

## Other defects fixed

- **Every RV note could be rewritten at launch.** Obsidian reports each existing file as created while the vault loads, and the plugin listened too early. Older than this batch.
- **RV-B101.** Each trip from a note to the hub left a dead hub view that every refresh still called.
- **RV-B104.** Any `.base` file got the RV bar.
- **RV-B114.** Opening the map in a hub note collapsed the layout in Live Preview. Reading view was fine.
- **RV-B115.** Without Meta Bind, the button blocks printed as code above the callouts.
- A base embedded in a plain note on a phone stopped 48px short of the right edge.

## Why the tests missed these

About a third of the unit tests (219 of 638) read `src/` or `styles.css` as text. About 36 check nothing else. Three patterns let real failures through:

| Pattern | Example | What happened |
|---|---|---|
| Matching a CSS rule by regex | desktop bar padding | the rule was there, and another rule overrode it |
| Checking arithmetic the test supplies | `49 + 52 === 101` as proof the bar does not overlap | could not fail |
| A stand-in that does nothing | `BasesView.register()` in the stub | hid the listener leak |

Changed: those tests were replaced, the stub now runs cleanups the way Obsidian does, the runner finds test files by itself, and new unit tests cover location, base detection, native notes, and buttons. The live run covers layout, stacking, and file changes, which unit tests cannot.

Not changed: the other source-text tests. They are weak evidence, and rewriting them all was not worth the risk in one night. Replace them as each area is next touched.

## Not covered

- A real iPhone: the location prompt, safe areas, and the on-screen keyboard.
- Map tiles and address lookup. The test machine could not reach either service.
- Light theme.
