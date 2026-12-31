# AgentsView Tokens

A GNOME Shell 51 extension that tracks token usage — as measured by
[AgentsView](https://github.com/) (`agentsview report usage daily`) — in the
top bar. Clicking the indicator opens a popup next to the icon with a stacked-bar graph of the
past seven days. The popup header has a settings button (left) that opens
the extension preferences and a refresh button (right) that re-fetches on demand.
Hovering over any portion of a bar shows a tooltip with that day's date,
the model, and how many tokens that model used that day.

![The AgentsView icon in the top bar with its popup open: a stacked-bar graph of token usage by model over the past seven days](screenshot.png)

The closest installed parallel is the *Claude Code Usage Monitor* extension;
this one follows its idioms (a `PanelMenu.Button` indicator placed with
`Main.panel.addToStatusArea`, `GLib.timeout_add_seconds` polling, and
`connectObject`/`disconnectObject` settings wiring), but reads AgentsView
instead of Claude credentials and uses a `PopupMenu` anchored to the indicator
menu.

## What "tokens" means

`agentsview report usage daily --json` reports, per day, `inputTokens`,
`outputTokens`, `cacheCreationTokens` and `cacheReadTokens`. The panel
shows their sum (cache tokens included by default; the *Count cache
tokens* preference switches to input + output only). The popup stacks all
four components so the composition is visible.

## Usage

```sh
./install.sh           # copy into ~/.local/share/gnome-shell/extensions/
./install.sh --enable  # also enable in the live shell
```

The live shell only discovers a *newly* installed extension after a
restart/login, so the first time you will need to log out and back in
(or test in a nested shell, below). After that, updates via `install.sh`
and `gnome-extensions enable` take effect without a restart.

Preferences: auto-refresh (default on, every 60 s), refresh on popup open
(default on — the alternative when auto-refresh is off), cache counting,
panel position, and the `agentsview` command path. With auto-refresh off,
the popup shows the last fetched data until it is opened (if refresh on
open is on) or the refresh button is used.

Each refresh runs one query:

```sh
agentsview report usage daily --since <today-6> --until <today> --no-sync --json
```

`--no-sync` is the default because the AgentsView daemon watches agent
sources, so the archive is already fresh; the *Sync before refresh*
preference drops the flag if you want an explicit sync first.

## Developing / testing without restarting GNOME

Extensions are loaded into the shell process, so new code normally needs a
new shell process. On Wayland that means logging out — unless you use a
**nested shell**, which runs a second `gnome-shell` inside a window:

```sh
./scripts/test-nested.sh            # install, launch nested, enable, stay open
./scripts/test-nested.sh --quick    # automated check: enable, scan log, exit
```

The script starts a private D-Bus session, runs
`gnome-shell --devkit --wayland` (GNOME 49+; `--nested` on older versions),
points `XDG_CONFIG_HOME` at a throwaway directory so enabling the
extension there does not touch the host's dconf, and enables it through
`gnome-extensions` on the nested bus. By default it leaves the nested
window open (Ctrl-C to quit); with `--quick` it kills the shell after a
few seconds and fails if the log contains JS errors from this extension.

The nested window is an ordinary window on the host desktop, so it can
open behind other windows — raise it (Alt-Tab) if you don't see it. To
inspect the panel/popup live, open **Looking Glass** inside the nested
window (`Alt+F2` → `lg`): its Actors page shows the panel tree, and the
Evaluator can query `Main.panel.statusArea`. See the [GJS debugging
guide](https://gjs.guide/extensions/development/debugging.html) for
`SHELL_DEBUG`, `G_MESSAGES_DEBUG`, and Looking Glass. The extension
targets GNOME Shell 51 only (see the
[Shell 51 porting notes](https://gjs.guide/extensions/upgrading/gnome-shell-51.html)
— e.g. `St.BoxLayout` uses `orientation`, not the removed `vertical`).

Unit tests for the pure date/format/parsing logic (no shell needed):

```sh
node --test tests/usage.test.mjs
```

## Layout

| File | Purpose |
|---|---|
| `extension.js` | Panel indicator, popup chart, AgentsView polling |
| `usage.js` | Pure helpers: dates, totals, formatting, JSON parsing |
| `prefs.js` | Adw preferences window |
| `stylesheet.css` | Panel, bar colors, popup styles |
| `schemas/` | GSettings schema |
| `scripts/test-nested.sh` | Nested-shell smoke test |
| `tests/usage.test.mjs` | Node tests for `usage.js` |

## AI assistance

This extension was developed with AI assistance (an AI coding agent),
with human review and manual testing in a nested GNOME Shell.