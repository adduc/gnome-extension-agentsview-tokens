#!/bin/sh
# Install (or update) the extension into the user extensions directory and
# compile its schemas. Pass --enable to enable it in the live shell; note
# the live shell only discovers a *newly* installed extension after a
# restart/login, so --enable works after the first login but not before.
# For iterating on code, use scripts/test-nested.sh instead of restarting
# the live session.
set -eu

UUID=agentsview-tokens@local
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"
SRC=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

mkdir -p "$DEST/schemas" "$DEST/icons"
cp "$SRC"/extension.js "$SRC"/prefs.js "$SRC"/usage.js \
   "$SRC"/stylesheet.css "$SRC"/metadata.json "$DEST"/
cp "$SRC"/icons/*.png "$DEST"/icons/
cp "$SRC"/schemas/*.gschema.xml "$DEST"/schemas/
glib-compile-schemas "$DEST"/schemas

echo "Installed $UUID -> $DEST"

if [ "${1:-}" = "--enable" ]; then
    gnome-extensions enable "$UUID"
    echo "Enabled $UUID"
fi