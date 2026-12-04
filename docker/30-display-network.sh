#!/bin/sh
# Runs when the container starts (nginx image entrypoint hook). Tells the
# configurator's Displays page where to look for displays: HOST_IP (this
# computer's address on the home network, to scan its network) and
# DISPLAY_IPS (display addresses, separated by commas), both from compose.

set -u

json_escape() {
  printf '%s' "$1" | sed 's/[^0-9A-Za-z.,: ;-]//g'
}

printf '{"hostIp":"%s","displays":"%s"}\n' \
  "$(json_escape "${HOST_IP:-}")" "$(json_escape "${DISPLAY_IPS:-}")" \
  > /usr/share/nginx/html/display-network.json
