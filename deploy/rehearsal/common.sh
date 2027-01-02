#!/usr/bin/env bash
# Shared paths and target checks for the dedicated synthetic Linux host.

readonly config_dir=/etc/church-cms-rehearsal
readonly state_dir=/var/lib/church-cms-rehearsal
readonly project=church-cms-rehearsal
readonly database=church_cms_rehearsal
readonly app_unit=church-cms-rehearsal.service
readonly proxy_unit=church-cms-rehearsal-proxy.service
readonly service_user=church-cms-rehearsal
readonly origin=https://localhost:28444
readonly bun=/usr/local/bin/church-cms-rehearsal-bun

fail() {
  printf '[FAIL] %s\n' "$*" >&2
  exit 1
}

docker_local() {
  env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/root \
    docker --host unix:///var/run/docker.sock "$@"
}

compose() {
  env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/root \
    CHURCH_MONGO_PORT=28119 CHURCH_REDIS_PORT=6491 \
    docker --host unix:///var/run/docker.sock compose --env-file /dev/null \
    --project-directory "$config_dir" -f "$config_dir/compose.yaml" \
    -f "$config_dir/compose.mongo-limits.yaml" -p "$project" "$@"
}

runtime_settings() {
  printf '%s\n' \
    "APP_ORIGIN=$origin" \
    APP_PORT=28443 \
    'MONGO_URL=mongodb://127.0.0.1:28119/?replicaSet=church-local&directConnection=true' \
    "MONGO_DB=$database" \
    REDIS_URL=redis://127.0.0.1:6491 \
    "TLS_CERT=$config_dir/tls/localhost.pem" \
    "TLS_KEY=$config_dir/tls/localhost-key.pem" \
    "CSRF_KEY=$1"
}

require_host() {
  [[ $(uname -s) == Linux && $(ps -p 1 -o comm=) == systemd && $EUID == 0 ]] ||
    fail 'Use sudo on the dedicated Linux systemd rehearsal host.'
  [[ -S /var/run/docker.sock ]] || fail 'Start the local Docker daemon.'
}

validate_config() {
  [[ -f $config_dir/synthetic-only && $(cat "$config_dir/synthetic-only") == "$project" ]] ||
    fail 'Initialize the isolated host with bootstrap.sh --isolated-linux.'
  csrf_key=$(sed -n 's/^CSRF_KEY=//p' "$config_dir/runtime.env") ||
    fail 'Missing runtime.env. Restore the rehearsal host configuration.'
  [[ $csrf_key =~ ^[0-9a-f]{64}$ ]] &&
    cmp -s "$config_dir/runtime.env" <(runtime_settings "$csrf_key") ||
    fail 'Invalid rehearsal configuration. Restore the dedicated runtime.env before retrying.'
  unset csrf_key
  [[ $("$bun" --version) == 1.3.1 ]] || fail 'Restore Bun 1.3.1 for the rehearsal host.'
  openssl verify -CAfile "$config_dir/tls/root-ca.pem" "$config_dir/tls/localhost.pem" >/dev/null ||
    fail 'Restore the rehearsal TLS files and verify the local CA.'
}

check_compose_target() {
  local owners volumes owner
  owners=$(docker_local ps -a \
    --filter "label=com.docker.compose.project=$project" \
    --format '{{.Label "com.docker.compose.project.working_dir"}}')
  while IFS= read -r owner; do
    [[ -z $owner || $owner == "$config_dir" ]] ||
      fail 'The Compose project belongs to another deployment directory.'
  done <<< "$owners"

  volumes=$(docker_local volume ls --filter "name=^${project}_mongo_data$" \
    --format '{{.Name}} {{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.volume"}}')
  [[ -z $volumes || $volumes == "${project}_mongo_data $project mongo_data" ]] ||
    fail 'MongoDB volume ownership could not be verified.'
  if [[ -n $volumes && -z $(compose ps -aq mongo) ]]; then
    fail 'A MongoDB volume exists without its managed container. Verify ownership before retrying.'
  fi
}
