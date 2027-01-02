#!/usr/bin/env bash
set -euo pipefail
umask 077
source /etc/church-cms-rehearsal/common.sh

usage='Use deploy <artifact.tar.gz> <git-sha> <sha256> or recover.'
mode=${1:-}
case "$mode:$#" in
  deploy:4|recover:1) ;;
  *) fail "$usage" ;;
esac

require_host
exec 9>"$state_dir/rehearsal.lock"
flock -n 9 || fail 'Another deployment or recovery owns the rehearsal lock. Wait and retry.'
validate_config
check_compose_target

readonly maintenance="$state_dir/maintenance"
readonly ca="$config_dir/tls/root-ca.pem"
stage=
previous=
resume_previous=false
phase='preflight'

is_sha() { [[ $1 =~ ^[0-9a-f]{40}$ ]]; }

cleanup() {
  local result=$?
  trap - EXIT
  if (( result != 0 )); then
    if [[ -f $maintenance ]]; then
      systemctl stop "$proxy_unit" "$app_unit" || true
      printf '[FAIL] %s. The verified backup is retained. Run sudo %s/rehearse.sh recover.\n' \
        "$phase" "$config_dir" >&2
    elif [[ $resume_previous == true ]]; then
      if ! start_verified "$previous"; then
        systemctl stop "$proxy_unit" "$app_unit" || true
        printf '[FAIL] The previous release could not restart. Inspect both service journals.\n' >&2
      fi
    else
      printf '[FAIL] %s. Check the failed operation above and the systemd journals.\n' "$phase" >&2
    fi
  fi
  if [[ -n $stage ]]; then rm -rf -- "$stage"; fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

curl_rehearsal() {
  curl --noproxy '*' --silent --show-error --fail --max-time 3 --cacert "$ca" "$@"
}

start_verified() {
  local revision=$1 headers page attempt
  systemctl start "$app_unit" "$proxy_unit" || return
  for (( attempt=0; attempt<20; attempt++ )); do
    if headers=$(curl_rehearsal -o /dev/null -D - "$origin/api/health/ready" 2>/dev/null) &&
      grep -Fqix "X-Church-Local-Revision: $revision" <<< "${headers//$'\r'/}" &&
      page=$(curl_rehearsal "$origin/owner/login" 2>/dev/null) &&
      grep -qi '<html' <<< "$page"; then
      printf '[READY] %s/owner/login at revision %s\n' "$origin" "$revision"
      return
    fi
    sleep 1
  done
  printf '[FAIL] HTTPS readiness, revision or login page check failed for %s.\n' "$revision" >&2
  return 1
}

select_release() {
  ln -sfn -- "$state_dir/releases/$1" "$state_dir/current.next"
  mv -Tf -- "$state_dir/current.next" "$state_dir/current"
}

load_current() {
  local target
  if [[ -e $state_dir/current || -L $state_dir/current ]]; then
    target=$(readlink -- "$state_dir/current") || fail 'The current release must be a managed link.'
    previous=${target##*/}
    is_sha "$previous" && [[ $target == "$state_dir/releases/$previous" && -d $target ]] ||
      fail 'The current release target is invalid.'
  fi
}

prepare_release() {
  local artifact=$1 revision=$2 expected=$3 digest target
  is_sha "$revision" && [[ $expected =~ ^[0-9a-f]{64}$ && -f $artifact ]] ||
    fail 'Provide a release artifact, its 40-character Git SHA and its expected SHA-256 digest.'
  stage=$(mktemp -d "$state_dir/releases/.pending-XXXXXXXX")
  install -m 0600 -- "$artifact" "$stage/archive"
  digest=$(sha256sum "$stage/archive")
  [[ ${digest%% *} == "$expected" ]] || fail 'Artifact checksum mismatch.'
  target="$state_dir/releases/$revision"
  if [[ -d $target ]]; then
    [[ $(cat "$target/artifact.sha256") == "$expected" ]] ||
      fail 'This Git revision is already installed with another artifact digest.'
    return
  fi

  mkdir "$stage/payload"
  python3 - "$stage/archive" "$stage/payload" <<'PY'
import pathlib
import sys
import tarfile

allowed = {"api", "dist", "scripts", "package.json", "bun.lock", "revision"}
with tarfile.open(sys.argv[1], "r:gz") as archive:
    seen = set()
    for member in archive.getmembers():
        path = pathlib.PurePosixPath(member.name)
        if (path.is_absolute() or not path.parts or ".." in path.parts
                or path.parts[0] not in allowed or path in seen
                or not (member.isfile() or member.isdir())):
            raise SystemExit("Unexpected path, link or entry type in the release archive.")
        seen.add(path)
    archive.extractall(sys.argv[2], filter="data")
PY
  [[ $(cat "$stage/payload/revision") == "$revision" && -f $stage/payload/dist/index.html &&
    -f $stage/payload/api/main.ts && -f $stage/payload/scripts/schema-update.ts ]] ||
    fail 'The artifact is incomplete or its Git revision does not match.'

  chmod 0711 "$stage"
  chown -R "$service_user:$service_user" "$stage/payload"
  (
    cd -- "$stage/payload"
    runuser -u "$service_user" -- "$bun" --no-env-file install --production --frozen-lockfile --ignore-scripts
  ) 9>&-
  chown -hR root:root "$stage/payload"
  chmod -R a+rX "$stage/payload"
  printf 'CHURCH_LOCAL_REVISION=%s\n' "$revision" > "$stage/payload/release.env"
  printf '%s\n' "$expected" > "$stage/payload/artifact.sha256"
  mv -T -- "$stage/payload" "$target"
}

start_dependencies() {
  local mongo_container expected_volume
  compose up -d --no-recreate --wait --wait-timeout 120
  [[ $(compose port mongo 27017) == 127.0.0.1:28119 &&
    $(compose port redis 6379) == 127.0.0.1:6491 ]] ||
    fail 'Docker published ports do not match the rehearsal target.'
  mongo_container=$(compose ps -q mongo)
  expected_volume=$(docker_local inspect --format '{{range .Mounts}}{{if eq .Destination "/data/db"}}{{.Name}}{{end}}{{end}}' "$mongo_container")
  [[ $expected_volume == "${project}_mongo_data" ]] || fail 'Unexpected MongoDB data volume.'
  compose exec -T mongo mongosh --quiet --eval '
    try { rs.status() } catch (error) {
      if (error.code !== 94) throw error;
      if (rs.initiate({_id:"church-local",members:[{_id:0,host:"localhost:27017"}]}).ok !== 1) quit(1);
    }
    for (let i = 0; i < 60; i++) {
      if (db.hello().isWritablePrimary) quit(0);
      sleep(500);
    }
    quit(1);'
}

verify_backup() {
  local backup_dir=$1
  [[ -s $backup_dir/database.archive.gz && -s $backup_dir/database.sha256 ]] ||
    fail 'The recovery archive or its checksum is missing.'
  (cd -- "$backup_dir" && sha256sum --status -c database.sha256) ||
    fail 'The recovery archive checksum does not match.'
  compose exec -T mongo mongorestore --archive --gzip --dryRun \
    --nsInclude "$database.*" < "$backup_dir/database.archive.gz"
}

deploy() {
  local artifact=$1 revision=$2 digest=$3 backup_dir
  [[ ! -e $maintenance ]] || fail 'An interrupted deployment requires recovery before retrying.'
  load_current
  phase='artifact verification and release staging'
  prepare_release "$artifact" "$revision" "$digest"
  phase='starting and verifying rehearsal dependencies'
  start_dependencies

  phase='draining the application and verifying its backup'
  if [[ -n $previous ]] && systemctl is-active --quiet "$app_unit"; then resume_previous=true; fi
  systemctl stop "$proxy_unit" "$app_unit"
  backup_dir=$(mktemp -d "$state_dir/backups/deploy-XXXXXXXX")
  compose exec -T mongo mongodump --db "$database" --archive --gzip > "$backup_dir/database.archive.gz"
  (cd -- "$backup_dir" && sha256sum database.archive.gz > database.sha256)
  verify_backup "$backup_dir"
  printf '%s\n%s\n' "${backup_dir##*/}" "${previous:-none}" > "$state_dir/maintenance.next"
  mv -T -- "$state_dir/maintenance.next" "$maintenance"
  printf '[PASS] Verified backup: %s\n' "$backup_dir/database.archive.gz"

  phase='applying and verifying the database schema'
  (
    while IFS='=' read -r key value; do export "$key=$value"; done < "$config_dir/runtime.env"
    cd -- "$state_dir/releases/$revision"
    runuser -u "$service_user" -- "$bun" --no-env-file scripts/schema-update.ts --rehearsal
  ) 9>&-

  phase='starting and verifying the candidate release'
  select_release "$revision"
  start_verified "$revision"
  rm -- "$maintenance"
}

recover() {
  local backup_dir baseline
  [[ -f $maintenance ]] || fail 'There is no pending deployment to recover.'
  mapfile -t saved < "$maintenance"
  [[ ${#saved[@]} == 2 && ${saved[0]} =~ ^deploy-[a-zA-Z0-9]+$ ]] ||
    fail 'The maintenance record is invalid.'
  baseline=${saved[1]}
  if [[ $baseline != none ]]; then
    is_sha "$baseline" && [[ -d $state_dir/releases/$baseline ]] ||
      fail 'The previous release is missing or invalid.'
  fi

  phase='stopping rehearsal writers and verifying the recovery archive'
  systemctl stop "$proxy_unit" "$app_unit"
  start_dependencies
  backup_dir="$state_dir/backups/${saved[0]}"
  verify_backup "$backup_dir"

  phase='restoring the dedicated synthetic database'
  compose exec -T mongo mongosh --quiet "$database" --eval 'if (db.dropDatabase().ok !== 1) quit(1);'
  compose exec -T mongo mongorestore --archive --gzip --stopOnError --bypassDocumentValidation \
    --nsInclude "$database.*" < "$backup_dir/database.archive.gz"
  if [[ $baseline != none ]]; then
    phase='verifying the restored release'
    select_release "$baseline"
    start_verified "$baseline"
  else
    rm -f -- "$state_dir/current"
    printf '[PASS] Restored the pre-deployment database. No previous release was installed.\n'
  fi
  rm -- "$maintenance"
  printf '[PASS] Rehearsal recovery complete.\n'
}

case "$mode" in
  deploy) deploy "$2" "$3" "$4" ;;
  recover) recover ;;
esac
