#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
source ./common.sh

[[ $# == 2 && $1 == --isolated-linux && -x $2 ]] ||
  fail 'Usage: sudo bash deploy/rehearsal/bootstrap.sh --isolated-linux /absolute/path/to/bun'
require_host
[[ $("$2" --version) == 1.3.1 ]] || fail 'Provide the pinned Bun 1.3.1 executable.'
[[ -x /usr/sbin/nginx ]] || fail 'Install Nginx on the isolated host first.'
[[ ! -e $config_dir && ! -e $state_dir && ! -e $bun ]] ||
  fail 'Rehearsal host paths already exist. Use a fresh isolated host for bootstrap.'
if getent passwd "$service_user" >/dev/null || systemctl cat "$app_unit" >/dev/null 2>&1 ||
  systemctl cat "$proxy_unit" >/dev/null 2>&1; then
  fail 'A rehearsal service account or service is already present.'
fi

useradd --system --user-group --home-dir "$state_dir/cache" --no-create-home \
  --shell /usr/sbin/nologin "$service_user"
install -d -m 0755 "$config_dir" "$state_dir" "$state_dir/releases"
install -d -m 0700 "$state_dir/backups"
install -d -m 0700 -o "$service_user" -g "$service_user" "$state_dir/cache"
install -m 0755 "$2" "$bun"
install -m 0644 common.sh nginx.conf "$config_dir"
install -m 0644 ../../compose.yaml ../../compose.mongo-limits.yaml "$config_dir"
install -m 0755 rehearse.sh "$config_dir"
install -m 0644 "$app_unit" "$proxy_unit" /etc/systemd/system/

# Generate a CA and a loopback certificate without updating system trust.
"$bun" --no-env-file -e 'import { localTls } from "../../scripts/local-tls"; await localTls("/etc/church-cms-rehearsal/tls");'
chown root:"$service_user" "$config_dir/tls" "$config_dir/tls/localhost-key.pem"
chmod 0750 "$config_dir/tls"
chmod 0644 "$config_dir/tls/root-ca.pem" "$config_dir/tls/localhost.pem"
chmod 0640 "$config_dir/tls/localhost-key.pem"
runtime_settings "$(openssl rand -hex 32)" > "$config_dir/runtime.env"
printf '%s\n' "$project" > "$config_dir/synthetic-only"
systemctl daemon-reload
printf '[READY] Synthetic rehearsal host initialized. Run the deploy command with a release artifact.\n'
