#!/bin/sh
# Smoke-test the extension in a nested GNOME Shell, without restarting or
# touching the live session.
#
#   ./scripts/test-nested.sh            # leave the nested shell open to click around
#   ./scripts/test-nested.sh --quick    # automated check: enable, scan log, exit
#
# How it works (GNOME 49+, see gjs.guide "Debugging"):
#   * a private D-Bus session bus is started, so the nested shell can
#     export org.gnome.Shell without clashing with the host session;
#   * gnome-shell --devkit --wayland runs in a window on top of the host;
#   * XDG_CONFIG_HOME points at a throwaway directory, so enabling the
#     extension in the nested shell does not write enabled-extensions
#     into the host's dconf;
#   * the extension is installed first (install.sh), then enabled through
#     `gnome-extensions` pointed at the nested bus.
#
# By default the nested shell stays open (Ctrl-C in this terminal to
# quit), so you can actually see the panel indicator and click it. Pass
# --quick for the automated check instead: the shell is killed after a
# few seconds and the log is scanned for JS errors.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
UUID=agentsview-tokens@local
KEEP_OPEN=1
[ "${1:-}" = "--quick" ] && KEEP_OPEN=0

"$ROOT/install.sh"

TMP=$(mktemp -d)
LOG="$TMP/nested-shell.log"
export XDG_CONFIG_HOME="$TMP/config"
mkdir -p "$XDG_CONFIG_HOME"

# Private session bus; capture address and pid for cleanup.
BUS_OUT=$(dbus-daemon --session --fork --print-address=1 --print-pid=1)
BUS_ADDR=$(printf '%s\n' "$BUS_OUT" | sed -n '1p')
BUS_PID=$(printf '%s\n' "$BUS_OUT" | sed -n '2p')
export DBUS_SESSION_BUS_ADDRESS="$BUS_ADDR"
echo "Nested bus: $BUS_ADDR"

cleanup() {
    [ -n "${SHELL_PID:-}" ] && kill "$SHELL_PID" 2>/dev/null || true
    [ -n "${BUS_PID:-}" ] && kill "$BUS_PID" 2>/dev/null || true
    rm -rf "$TMP"
}
trap cleanup EXIT INT TERM

SHELL_DEBUG=all G_MESSAGES_DEBUG=all \
    gnome-shell --devkit --wayland >"$LOG" 2>&1 &
SHELL_PID=$!

# Wait until the nested shell answers on its bus.
echo "Waiting for nested shell…"
i=0
until gnome-extensions list >/dev/null 2>&1; do
    i=$((i + 1))
    if [ "$i" -gt 30 ]; then
        echo "Nested shell did not start; log:" >&2
        tail -n 40 "$LOG" >&2
        exit 1
    fi
    sleep 1
done

gnome-extensions enable "$UUID"
sleep 3
gnome-extensions show "$UUID" || true

if [ "$KEEP_OPEN" -eq 1 ]; then
    echo "Nested shell is open (pid $SHELL_PID) — look for the new desktop window."
    echo "Click the token indicator in its top bar to try the modal. Ctrl-C to quit."
    wait "$SHELL_PID" || true
    exit 0
fi

echo "--- log scan: JS errors / extension messages ---"
grep -nE 'JS ERROR|JS LOG|AgentsView Tokens|Failed to load extension' "$LOG" | head -n 40 || echo "(no errors found)"

# The nested shell also loads every host-enabled extension, so other
# extensions may log errors here. Only ours fail the test.
if grep -n 'JS ERROR' "$LOG" | grep -q 'agentsview-tokens'; then
    echo "FAIL: JS errors from agentsview-tokens in nested shell log" >&2
    exit 1
fi
if grep -n 'Failed to load extension' "$LOG" | grep -q 'agentsview-tokens'; then
    echo "FAIL: agentsview-tokens failed to load in nested shell" >&2
    exit 1
fi
echo "OK: extension enabled in nested shell without JS errors"