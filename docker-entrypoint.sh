#!/bin/sh
# Starts MD Notes as a normal user and makes sure that the folders are writable.
set -e
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
NOTES_DIR="${NOTES_DIR:-/notes}"
DATA_DIR="${DATA_DIR:-/data}"
export HOME=/tmp

if [ "$(id -u)" = "0" ]; then
  for d in "$NOTES_DIR" "$DATA_DIR"; do
    mkdir -p "$d"
    if [ "${FIX_PERMISSIONS:-true}" = "true" ]; then
      # only adjust if folders or files don't belong to the app's user
      if [ -n "$(find "$d" \( ! -user "$PUID" -o ! -group "$PGID" \) -print -quit 2>/dev/null)" ]; then
        case "$SERVER_LANG" in
          [dD][eE]*) echo "Passe Besitzrechte von $d an ($PUID:$PGID) ..." ;;
          *) echo "Adjusting ownership of $d ($PUID:$PGID) ..." ;;
        esac
        chown -hR "$PUID:$PGID" "$d"   # -h: the links themselves, never their target
      fi
    fi
  done
  exec su-exec "$PUID:$PGID" "$@"
fi
exec "$@"
