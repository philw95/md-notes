#!/bin/sh
# Startet MD Notes als normaler Benutzer und sorgt dafür, dass die Ordner beschreibbar sind.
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
      # nur anpassen, wenn Ordner oder Dateien nicht dem App-Benutzer gehören
      if [ -n "$(find "$d" \( ! -user "$PUID" -o ! -group "$PGID" \) -print -quit 2>/dev/null)" ]; then
        case "$SERVER_LANG" in
          [dD][eE]*) echo "Passe Besitzrechte von $d an ($PUID:$PGID) ..." ;;
          *) echo "Adjusting ownership of $d ($PUID:$PGID) ..." ;;
        esac
        chown -hR "$PUID:$PGID" "$d"   # -h: Verknüpfungen selbst, nie ihr Ziel
      fi
    fi
  done
  exec su-exec "$PUID:$PGID" "$@"
fi
exec "$@"
