#!/usr/bin/env bash
# Builds the Docker image and checks that it starts. Run with: npm run test:docker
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

check() { if eval "$2" > /dev/null; then echo "ok      $1"; else echo "FAILED  $1"; exit 1; fi; }
check 'responds and offers the setup'     "curl -fsS http://127.0.0.1:$port/auth/config | grep '\"setup\":true'"
check 'serves the login page in German'   "curl -fsS -H 'Accept-Language: de' http://127.0.0.1:$port/login | grep '<title>Anmelden'"
check 'serves the login page in English'  "curl -fsS http://127.0.0.1:$port/login | grep '<title>Sign in'"
check 'Git versioning is active'          "docker logs $name 2>&1 | grep 'Git versioning active'"
check 'does not run as root'              "[ \"\$(docker exec $name stat -c %u /notes/.git)\" = 1000 ]"
