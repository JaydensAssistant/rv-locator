# Design tokens

What RV Locator looks like today, measured on 2026-12-29 from computed styles in Obsidian 1.13.7: dark theme, default Obsidian colors, 430px phone emulation and a 1600px desktop. This records the design. It does not change it, and it does not follow any vault theme.

A change to a value here is a design change and needs Jayden's yes.

## Color

Urgency comes from days since Last Spoke divided by the priority's threshold.

| Band | Range | Glyph | Traffic light (default) |
|---|---|---|---|
| 0 | below 1 | ○ | `#1f8a4c` |
| 1 | 1 to 2 | ! | `#f2ae00` |
| 2 | 2 to 3 | !! | `#e06a00` |
| 3 | 3 and up | !!! | `#d63c3c` |

- Five more themes and a custom set live in `src/urgency-palette.ts`. That file is the only place for a band color.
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

On an iPhone a capsule and a tray take the place of the bar's tabs (`src/nav-selector.ts`):

| Part | Value |
|---|---|
| Capsule | 88px from the right, 28px from the bottom, 48px tall. It fills the room beside the native pill, 12px off it: the screen less 134px, less 52px for each button in the pill, up to 204px. On a 430px screen that is 192, 140, or 88px for 2, 3, or 4 buttons. On a 393px screen, 155, 103, or 51px |
| Tight screens | the gap to the pill closes to 6px before the capsule goes under 48px. Where less than 36px is left (4 buttons under 372px wide), a 48px capsule sits above the row, 88px up, and the tray above it |
| Pill buttons | 2, and 1 more when the tab can go back. Forward counts as 4 until it is checked on a phone. So does a history that cannot be read (`src/nav-history.ts`) |
| Capsule content | 22px icon, 6px gap, 15px label at weight 500, and a 10px chevron at 60% white on the right. From 96px all three, from 78px no chevron, below that the icon alone in the middle. Side padding 16px, easing to 10px |
| Capsule motion | the right edge stays, the left one moves. Shrinks at once in 180ms. Grows after 60ms, in 300ms. Slows to a stop, no bounce. Label and chevron fade in 100ms, first out and last in. None on first appearance, on a new screen size, or with Reduce Motion |
| Hide and show | opacity and a scale of 1.10 when away, no blur. Hide: 105ms hold, 120ms linear. Show: 75ms hold, 240ms ease-in-out. In a note both holds are 30ms. Obsidian's own bars are told once the fade is on screen. The fade is the same on the hub, the base, and a note. No motion with Reduce Motion (`src/capsule-fade.ts`) |
| Map button stack | 12px from the right, the hub card's margin, in a split and full screen (`--rv-map-stack-gap`). Full screen: 44px buttons 12px apart from the top safe area. Split: 40px buttons, 8px apart. They never shrink or move closer: the map is at least 252px above the phone navigation (`MAP_FLOOR_PX`), which leaves 12px under the last one |
| Tray | 64px tall, 28px radius, 28px from each side, 88px from the bottom |
| Lit slot | 95% of the slot, in its middle, 23px radius, the hub color at 22%, white text. A visit lights none. Map lights while a map is open |
| Dock icons | `house`, `funnel`, `list-filter`, `flag`, `map`. The computer's bar uses the same ones. `earth` marks one place |
| Dock words | Filter: the first changed value, then +n for the rest. A word and its arrow are centered as one run |
| More sorts | a fade over 15% of the row at an edge with more past it, down to 15%. No chevron |
| Dock motion | capsule to tray: 10px up and from 94%, 340ms spring, fade 120ms. Away: 180ms, fade 140ms. Tray, Sort, and Filter change places without moving: in 120ms, out 100ms. All turn around mid-flight. Reduce Motion: fades only |
| Filter icons | the default shows its category: `layers`, `moon`, `user`, `flag`. RV `user-round-check`, Study `book-user`, Archive `archive`, Awake `sun`, Snoozed `moon`, Men and Women the card's own figures, Uncovered `book-alert`, Covered `book-check` |
| Top of every page | iPhone: a fade from 25% at the top of the screen to whole 12px under the round buttons (`--rv-top-fade`), on the page's own frame. The same on a hub, a base, and a note, at rest or scrolled, bars shown or away. A list rests where it ends. On a computer: 24px under the bar, once scrolled |
| You are here | a 26px dot in the accent with a 3px white ring, its center on the place. An arrow outside it, 15px wide and 14px tall, from 15.5px to 29.5px off the center, with a 1px line: white in light mode, near black in dark. No heading, no arrow. Compass first, then the GPS course while moving (`src/heading.ts`) |
| Glass A | `rgba(38, 38, 38, 0.74)`, 20px blur, 140% saturation. Everything glass, in light mode |
| Glass E | `rgba(60, 60, 60, 0.49)`, 17px blur, 180% saturation. The capsule, the tray, the search and sort strip, and the map buttons, in dark mode. Jayden's pick, 2026-12-30 |
| Glass, light mode | Glass A on all of them. White text on E over a white page is 2.7:1, under the 4.5:1 floor. Jayden's decision, 2026-12-30 |
| Hub note | no box around the list. Cards run to the note's margin, or keep 10px where the note has none. The row above the list scrolls away with it |
| Visit dashboard | one box: 7% of the text color over the page, 12px radius, 12px padding, no line. Visit Facts inside it: page color, 1px line at 22% of the text color, 12px radius |
| Glass, all | pressed `rgba(70, 70, 75, 0.78)`, shadow `0 4px 16px` at 22%, white text |
| Rim, map buttons | 1px, white: 35% on top, 12% at the middle, 8% at the bottom |
| Rim, Glass E | 1px, white, the same from the top and from the bottom: 31% at the edge, 14% at 1px, 13% at 4px, 5% at 12px, 2% from 20px in. Fitted to the native pill in Jayden's screenshots of 2026-12-30 |
| Search pill | Nothing opens it for now: the hub's search row was taken out 2027-01-02. 44px tall, 22px radius, 28px from the left. With the keyboard up it ends 12px short of the app's round X (44px, 8px from the edge) and sits 8px over the keyboard. 20px magnifier, 17px text, no X of its own. Variant A, Jayden's pick, 2026-12-30 |
| Credit and scale | iPhone: bare 8px text on an 11.2px line, 8.4px from the bottom, 24px from the sides, white at 88% with a black halo. Light mode: black at 82% with a white one. The scale line is at most 38.4px |
| Press | capsule 1.06, map button 1.10, tray slot 1.04. Grows in 160ms, settles in 350ms with a small overshoot. Still with Reduce Motion |
| Split map | runs to the bottom of the screen. The credit, the scale, and the map's center stay above the lowest 88px |
| `--rv-bar-band` | 88px |

The glass follows Apple's written guidance for the regular Liquid Glass variant. Apple gives no numbers for it, so these are our own, to be tuned by eye against the native buttons. Sources: [Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [Applying Liquid Glass to custom views](https://developer.apple.com/documentation/SwiftUI/Applying-Liquid-Glass-to-custom-views), and WWDC25 sessions [219](https://developer.apple.com/videos/play/wwdc2025/219/) and [323](https://developer.apple.com/videos/play/wwdc2025/323/).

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

## Settings

| Part | Phone | Desktop |
|---|---|---|
| Accent | band 0 of the urgency colors (`--rv-modal-accent`), also for sliders and toggles | same |
| Tab row | one bordered row, 8px radius, equal parts, icon over label, 48px tall | same row, icon beside label, 32px tall |
| Section heading | 16px Lucide icon in the accent, then the name | same |
| Saved entry row | name left, outlined buttons right, 40px tall, 6px radius | 32px tall buttons |
| County field | field and 40px chevron joined, 1px accent border, 6px radius | same |

Settings and onboarding draw counties, the key field, and the schedule with the same code.

## Setup guide

| Part | Phone | Desktop |
|---|---|---|
| Sheet | same full height sheet as other modals, no title strip | 640px wide, up to 660px tall |
| Progress | five short bars, on in the accent | same |
| Head | Lucide icon in the accent, 20px title, one or two lines of muted text, centered | same |
| Rows | icon left, name over text, 1px divider | same |
| Miles and Kilometers | two equal buttons, the chosen one filled | same |
| Footer | Back or Not now outlined on the left, the next action filled on the right, 44px tall | 40px tall |

## Inconsistencies

These are real mismatches in the current build. None were changed.

1. "Change" and "Didn't study" in Log visit are 8.6px on a phone. The next smallest control label is 10px.
2. Radii in use are 4, 6, 8, and 12px. Fields use 6px in sheets and 4px on the note.
3. The bar's 52px is also written as a plain `min-height` in five places in `styles.css`, beside the token.
4. `styles.css` still has rules for `.rv-study-change-modal`, which no longer exists.
