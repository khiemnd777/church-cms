#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$project_root"
browser_script="${1:-browser-check.ts}"
case "$browser_script" in browser-check.ts|browser-churches.ts|browser-ui-standard.ts|browser-accounts.ts|browser-organization.ts|browser-members.ts|browser-member-avatars.ts|browser-families.ts|browser-organization-runtime.ts|browser-data-exchange.ts|browser-overview.ts|browser-attendance.ts|browser-qr.ts|browser-prep-classes.ts|browser-rites.ts|browser-certificates.ts|browser-p3-reporting.ts|browser-scheduling.ts|browser-programs.ts|browser-visitation.ts|browser-prayers.ts|browser-care.ts|browser-p4-integration.ts|browser-finance.ts|browser-income.ts|browser-expenses.ts|browser-payments.ts|browser-periods.ts|browser-reporting.ts|browser-excel-like-entry.ts|browser-entitlement-catalog.ts) ;; *) exit 2 ;; esac
container_name="church-cms-p1-verify-$(date +%s)-$$"
avatar_tools_dir=""
cleanup() {
  docker rm "$container_name" >/dev/null 2>&1 || true
  if [[ -n "$avatar_tools_dir" ]]; then
    rm -f "$avatar_tools_dir/mongodump" "$avatar_tools_dir/mongorestore"
    rmdir "$avatar_tools_dir"
  fi
}
trap cleanup EXIT
build_dir="$project_root/dist"
default_evidence="output/p1.3"
if [[ "$browser_script" == "browser-excel-like-entry.ts" ]]; then
  default_evidence="output/excel-like-entry"
  if [[ "${CHURCH_ENTRY_BUILD:-review}" == "standard" ]]; then
    build_dir="$project_root/output/excel-like-standard-dist"
    default_evidence="output/excel-like-entry-standard"
    bun run build --outDir "$build_dir"
  else
    build_dir="$project_root/output/excel-like-review-dist"
    bun run build --mode excel-like-review --outDir "$build_dir"
  fi
elif [[ "$browser_script" == "browser-entitlement-catalog.ts" ]]; then
  if [[ "${CHURCH_ENTRY_BUILD:-standard}" == "review" ]]; then
    build_dir="$project_root/output/entitlement-c-excel-like-dist"
    default_evidence="output/entitlement-c-excel-like"
    bun run build --mode excel-like-review --outDir "$build_dir"
  else
    build_dir="$project_root/output/entitlement-c-dist"
    default_evidence="output/entitlement-c-standard"
    bun run build --outDir "$build_dir"
  fi
else
  bun run build
fi
if [[ "$browser_script" == "browser-member-avatars.ts" ]]; then
  default_evidence="output/member-avatar"
  mkdir -p "$project_root/output/ui-reference-dist"
  avatar_tools_dir=$(mktemp -d "$project_root/output/.avatar-mongo-tools.XXXXXX")
  docker compose cp mongo:/usr/bin/mongodump "$avatar_tools_dir/mongodump"
  docker compose cp mongo:/usr/bin/mongorestore "$avatar_tools_dir/mongorestore"
  docker image inspect church-cms-browser:p1.1 >/dev/null 2>&1 ||
    docker build -f tools/browser.Dockerfile -t church-cms-browser:p1.1 .
else
  bun run build:ui
  docker build -f tools/browser.Dockerfile -t church-cms-browser:p1.1 .
fi
status=0
set --
if [[ "$(uname -s)" == "Linux" ]]; then
  # Compose publishes Mongo/Redis on host loopback; Docker Desktop supplies this alias on macOS.
  set -- --network host --add-host host.docker.internal:127.0.0.1
fi
if [[ -n "$avatar_tools_dir" ]]; then
  set -- "$@" -e CHURCH_BROWSER_MONGO_TOOLS=/work/mongo-tools \
    --mount "type=bind,source=$avatar_tools_dir,target=/work/mongo-tools,readonly"
fi
docker run "$@" --name "$container_name" --init --shm-size=512m -e CHURCH_BROWSER_CONTAINER=1 -e "CHURCH_ENTRY_BUILD=${CHURCH_ENTRY_BUILD:-review}" -e "CHURCH_EVIDENCE_DIR=${CHURCH_EVIDENCE_DIR:-$default_evidence}" \
 --mount "type=bind,source=$project_root/api,target=/work/api,readonly" \
 --mount "type=bind,source=$project_root/scripts,target=/work/scripts,readonly" \
 --mount "type=bind,source=$project_root/node_modules,target=/work/node_modules,readonly" \
 --mount "type=bind,source=$build_dir,target=/work/dist,readonly" \
 --mount "type=bind,source=$project_root/output/ui-reference-dist,target=/work/ui-reference-dist,readonly" \
 --mount "type=bind,source=$project_root/tools/ui-reference,target=/work/reference,readonly" \
 --mount "type=bind,source=$project_root/package.json,target=/work/package.json,readonly" \
 church-cms-browser:p1.1 bun "scripts/$browser_script" || status=$?
docker cp "$container_name:/work/output/." "$project_root/output/"
exit "$status"
