# agy-git-monitor

A lightweight, zero-dependency Antigravity plugin that displays and switches the active Git branch directly in the Antigravity composer footer with native visual consistency.

Repository: https://github.com/xxxizum1kxxx/agy-git-monitor

## Features

- **Native Composer Pill**: Mounts on the right side of `.agy-composer-footer` (immediately to the left of the Permissions and Send buttons), reusing Antigravity's native typography, pill geometry, and CSS theme variables (automatic light/dark mode).
- **Coexists with `agy-capsule`**: Automatically respects `agy-capsule` and native buttons across split panes and narrow widths (progressive label truncation → icon-only).
- **Live Sync**: Watches `.git/HEAD`, `.git/refs/heads`, and `.git/index` via `fs.watch` (with worktree support and `--no-optional-locks` read-only Git queries) so external `git switch` / `git checkout` commands reflect immediately.
- **Dirty Indicator**: Shows a subtle amber dot when the working tree has uncommitted changes, with a count in the hover tooltip.
- **Native Branch Switcher Popover**:
  - Top-layer HTML Popover opening cleanly above the input bar.
  - Combined header row showing the active branch alongside an instant search box (switchable local branches listed below, keyboard `↑`/`↓`/`Enter`/`Esc` navigation).
  - Zero-latency branch switching over CDP `Runtime.addBinding`, with inline error reporting on uncommitted-change conflicts.
- **Built-in Version Indicator & GitHub Self-Update**:
  - Compact bottom version bar inside the popover (`v0.1.0`) with one-click update checks and in-place self-update from official GitHub Releases (strict HTTPS host allowlist, pure-JS ustar archive validation, atomic staging with automatic rollback, and seamless self-reload).
- **Headless Sidecar**: Runs quietly in the background without adding extra sidebar panels. Automatically hides on non-Git workspaces.

## Install / Update / Uninstall

```sh
git clone https://github.com/xxxizum1kxxx/agy-git-monitor.git
cd agy-git-monitor

# Install or update (triggers automatic self-reload if already running)
sh install.sh

# Uninstall
sh uninstall.sh
```

After first install, enable **agy-git-monitor** on the Antigravity **Customizations** page. Once installed, future releases can be updated directly from the version bar at the bottom of the branch popover.

## Tests

Requires Node.js 22+ and Git:

```sh
node --test test/*.test.mjs
```

## License

[MIT](LICENSE)
