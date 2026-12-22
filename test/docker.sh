#!/usr/bin/env bash
# Baut das Docker-Image und prüft, ob es startet. Aufruf: npm run test:docker
set -eu
cd "$(dirname "$0")/.."
image=md-notes:test name=mdnotes-test port="${PORT:-3999}"
[ "${1:-}" = --no-build ] || docker build -t "$image" .

docker run -d --name "$name" -p "127.0.0.1:$port:3000" -e SECRET_KEY="$(openssl rand -base64 60 | tr -d '\n')" "$image" > /dev/null
trap 'docker rm -fv "$name" > /dev/null' EXIT
for _ in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$port/auth/config" > /dev/null 2>&1 && break
  sleep 1
done
docker logs "$name"

check() { if eval "$2" > /dev/null; then echo "ok      $1"; else echo "FEHLER  $1"; exit 1; fi; }
check 'antwortet und bietet die Einrichtung an'  "curl -fsS http://127.0.0.1:$port/auth/config | grep '\"setup\":true'"
check 'liefert die Login-Seite auf Deutsch aus'  "curl -fsS -H 'Accept-Language: de' http://127.0.0.1:$port/login | grep '<title>Anmelden'"
check 'liefert die Login-Seite auf Englisch aus' "curl -fsS -H 'Accept-Language: en' http://127.0.0.1:$port/login | grep '<title>Sign in'"
check 'Git-Versionierung läuft'                  "docker logs $name 2>&1 | grep 'Git-Versionierung aktiv'"
check 'läuft nicht als root'                     "[ \"\$(docker exec $name stat -c %u /notes/.git)\" = 1000 ]"
