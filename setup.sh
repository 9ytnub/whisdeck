#!/bin/sh
# Prepares your own server: ./setup.sh deck.example.com, or without a domain when Tailscale or another proxy gives it https.
set -eu
cd "$(dirname "$0")"
[ ! -e .env ] || { echo ".env is already here, so nothing was changed. Your owner password is in it."; exit 1; }
random() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
domain=${1:-}
case $domain in *[!A-Za-z0-9.-]*) echo "Give only the name, like deck.example.com"; exit 1 ;; esac
umask 077
{
  echo "OWNER_PASSWORD=$(random)"
  echo "DB_PASSWORD=$(random)"
  [ -z "$domain" ] || printf 'DOMAIN=%s\nCOMPOSE_PROFILES=https\n' "$domain"
} > .env
echo "Made .env. It holds your owner password (OWNER_PASSWORD), which opens the dashboard. Keep a copy somewhere safe."
echo "Now run:  docker compose up -d --build"
if [ -n "$domain" ]; then echo "Then open https://$domain/dashboard"
else echo "Then run  tailscale serve --bg 8080  and open the address it shows, followed by /dashboard"; fi
