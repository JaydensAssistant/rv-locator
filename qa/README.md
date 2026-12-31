# Live QA

Runs RV Locator inside the real Obsidian desktop app, on vaults this folder generates. It never opens a real vault. Every person and address is invented.

```
npm run build
xvfb-run -a -s "-screen 0 1700x1100x24" \
  node qa/run.mjs --obsidian /path/to/obsidian --deps /path/to/deps --out qa-out
```

- `--obsidian`: the binary from the Linux tarball at github.com/obsidianmd/obsidian-releases. Last run on 1.13.7.
- `--deps`: a folder with `meta/` (Meta Bind 1.5.1) and `templ/` (Templater 2.25.1), each holding that plugin's `main.js`, `manifest.json`, and `styles.css`.
- `--plugin`: another RV Locator build to test. Use it to compare with an older commit.
- `--only`: comma-separated parts of scenario names, such as `phone` or `fresh`.
- Playwright has to be resolvable. With a global install, set `NODE_PATH=$(npm root -g)`.

Screenshots, `results.json`, and the vaults land in `--out`. The exit code is 1 when a check fails.

| Vault | What it holds |
|---|---|
| `fresh` | RV Locator alone. The RV-78A acceptance vault. |
| `jayden` | Meta Bind, Templater, two hub notes that embed the base, `Return Visits.base`, six RV notes. |

Each scenario hashes the vault before launch and again at the end, so a rewrite or a deletion fails the run. A counted stand-in replaces the device position.

## After every Obsidian update

```
xvfb-run -a npm run check:hide -- --obsidian /path/to/obsidian
```

Takes about ten seconds. Hiding the phone bars must restyle the same few elements with 11, 38, and 80 cards, and every page edge must be what Obsidian alone would draw. It opens the app's empty start window, never a vault. The exit code is 1 when it fails.

- `--asar`: the stylesheet of another version, from an `obsidian-x.y.z.asar.gz` on the releases page. Use the version the phone runs. The browser engine stays that of `--obsidian`.
- `--plugin`: another RV Locator build. One from before the fix has to fail.
- `--json`: a file for the numbers.
- Last run: 1.15.0 and 1.16.2.

It fails when Obsidian changes how it draws the edges. The rules to update are at the end of `styles.css`, under RV-B178.

## About the phone runs

Phone runs use Obsidian's own mobile emulation. It has no safe-area insets, no iOS location prompt, and no on-screen keyboard. Those still need a real iPhone.
