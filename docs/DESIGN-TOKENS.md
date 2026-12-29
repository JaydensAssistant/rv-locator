# Design tokens

What RV Locator looks like today, measured on 2026-12-29 from computed styles in Obsidian 1.13.7: dark theme, default Obsidian colors, 430px phone emulation and a 1600px desktop. This records the design. It does not change it, and it does not follow any vault theme.

A change to a value here is a design change and needs Jayden's yes.

## Color

Urgency comes from days since Last Spoke divided by the priority's threshold.

| Band | Range | Glyph | Traffic light (default) |
|---|---|---|---|
| 0 | below 1 | ○ | `#1f8a4c` |
| 1 | 1 to 2 | ! | `#d6a100` |
| 2 | 2 to 3 | !! | `#e06a00` |
| 3 | 3 and up | !!! | `#d63c3c` |

- Fourteen more presets and a custom set live in `src/urgency-palette.ts`. That file is the only place for a band color.
- Snoozed is `#6b7a99`. The study pin is `#4c7dcc`.
- The hub, the base, and general sheets use band 0. A note and its sheets use that note's band.
- A badge has a 2px ring in the band color, a fill of that color at 22%, and ink adjusted for contrast.
- Everything else uses Obsidian's own variables, so it follows the theme.

## Bar

| Token | Value |
|---|---|
| `--rv-bar-band` | `52px` plus the bottom safe area |
| Slot | 48px tall, five equal widths, padding 4px 0 2px, 1px gap |
| Icon | 22px |
| Label | 10px, weight 500, line height 12px |
| Idle / on | `--text-muted` / the surface's urgency color |
| Position | phone: bottom of the screen. Desktop: under the view header, the pane's width |

`--rv-top-band` is the shared top band. `--rv-hub-top` is the top safe area plus 6px.

## Cards

| Part | Value |
|---|---|
| Card | 100px tall, 12px radius, 1px border, padding 8px 52px 8px 12px, 3px row gap |
| Accent | 4px inset stripe on the left, in the band color |
| List | padding 6px 10px 10px, 8px between cards |
| Badges | 28px circle, 2px ring, stacked on the right |
| Street | 9px, muted |
| Distance | 13px, weight 600, in the band color |

## Notes

| Part | Value |
|---|---|
| Callouts | 8px radius. Dashboard and Visit Facts padding 8px. Return Suggestions padding 12px |
| Householder name | 20.4px, weight 600, centered |
| Hub and Address fields | 40px tall, 4px radius, 1px border, padding 0 8px |
| Square buttons beside them | 40 by 40px, 4px radius |
| Visit buttons | five equal, 32px tall, 4px radius, icon 18px on phone and 16px on desktop |
| Visit button color | band color in OKLCH, 0.06 darker for each step to the right (`src/visit-buttons.ts`) |
| Age pill | 18px tall, 11px, weight 600, fully round |
| Visit note box | 13px, line height 18.85px, padding 8px 12px, 6px bottom corners |

## Sheets

| Part | Phone | Desktop |
|---|---|---|
| Size | screen width less 16px, height less 16px | 640px wide, height less 16px |
| Radius | 30px (Obsidian's) | 12px (Obsidian's) |
| Title | 16px, weight 600, centered | 20px, weight 600, left |
| Field label | 15px, weight 500 | 13px, weight 400 |
| Field | 40px tall, 6px radius | same |
| Chevron | 40px square, joined to the field, 1px band-color border | same |
| Actions | 44px tall, 4px radius | 40px tall, 4px radius |
| Bottom inset | `--rv-sheet-safe` only | 12px |

Cancel is left, a 1px outline in the band color. The main action is right and filled.

## Inconsistencies

These are real mismatches in the current build. None were changed.

1. "Change" and "Didn't study" in Log visit are 8.6px on a phone. The next smallest control label is 10px.
2. Radii in use are 4, 6, 8, and 12px. Fields use 6px in sheets and 4px on the note.
3. The bar's 52px is also written as a plain `min-height` in five places in `styles.css`, beside the token.
4. `styles.css` still has rules for `.rv-study-change-modal`, which no longer exists.
