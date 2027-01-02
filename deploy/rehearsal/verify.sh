#!/usr/bin/env bash
set -euo pipefail
umask 077
source /etc/church-cms-rehearsal/common.sh

[[ $# == 3 || $# == 6 ]] ||
  fail 'Usage: sudo bash verify.sh <bundle> <sha> <digest> [candidate-bundle candidate-sha candidate-digest]'
require_host
validate_config
check_compose_target
[[ ! -e $state_dir/current && ! -e $state_dir/maintenance && -z $(compose ps -aq) ]] ||
  fail 'The acceptance suite requires a freshly bootstrapped synthetic host.'
bundle=$(realpath -- "$1")
sha=$2
digest=$3
candidate_bundle=$(realpath -- "${4:-$bundle}")
candidate_sha=${5:-$sha}
candidate_digest=${6:-$digest}
readonly controller="$config_dir/rehearse.sh"
readonly override="/run/systemd/system/$app_unit.d"
logs=$(mktemp -d "$state_dir/verification-XXXXXXXX")
readonly logs
printf '[INFO] Rehearsal verification logs: %s\n' "$logs"

cleanup_verification() {
  local result=$?
  [[ ! -f $logs/runtime.env.original ]] || mv -f -- "$logs/runtime.env.original" "$config_dir/runtime.env"
  if [[ -f $override/rehearsal-test.conf ]]; then
    rm -- "$override/rehearsal-test.conf"
    systemctl daemon-reload
  fi
  if (( result != 0 )); then
    printf '[FAIL] Verification stopped. Check %s and the service journals.\n' "$logs" >&2
  fi
}
trap cleanup_verification EXIT

expect_failure() {
  local name=$1 expected=$2
  shift 2
  if "$controller" "$@" > "$logs/$name.log" 2>&1; then
    fail "$name unexpectedly succeeded."
  fi
  if ! grep -Fq -- "$expected" "$logs/$name.log"; then
    tail -n 25 "$logs/$name.log"
    fail "$name did not report the expected failure."
  fi
  printf '[PASS] %s\n' "$name"
}

db() { compose exec -T mongo mongosh --quiet "$database" --eval "$1"; }
assert_ready() {
  local revision=$1 headers
  headers=$(curl --noproxy '*' -fsS --cacert "$config_dir/tls/root-ca.pem" \
    -o /dev/null -D - "$origin/api/health/ready")
  grep -Fqix "X-Church-Local-Revision: $revision" <<< "${headers//$'\r'/}" ||
    fail "Unexpected active release. Expected $revision."
}

cp -- "$config_dir/runtime.env" "$logs/runtime.env.original"
rm -- "$config_dir/runtime.env"
expect_failure 'missing configuration blocks deployment' 'Missing runtime.env' deploy "$bundle" "$sha" "$digest"
sed 's/^MONGO_DB=.*/MONGO_DB=invalid_fixture_target/' "$logs/runtime.env.original" > "$config_dir/runtime.env"
expect_failure 'wrong database blocks deployment' 'Invalid rehearsal configuration' deploy "$bundle" "$sha" "$digest"
mv -- "$logs/runtime.env.original" "$config_dir/runtime.env"
expect_failure 'wrong checksum blocks deployment' 'Artifact checksum mismatch' deploy "$bundle" "$sha" "$(printf '%064d' 0)"
[[ -z $(compose ps -aq) ]] || fail 'Preflight created containers.'

"$controller" deploy "$bundle" "$sha" "$digest" > "$logs/fresh-deploy.log" 2>&1 &
first=$!
seen=false
for (( attempt=0; attempt<200; attempt++ )); do
  if ! flock -n "$state_dir/rehearsal.lock" true; then
    seen=true
    break
  fi
  sleep 0.05
done
if [[ $seen != true ]]; then
  wait "$first" || tail -n 35 "$logs/fresh-deploy.log"
  fail 'Could not observe the first deployment lock.'
fi
expect_failure 'second deployment cannot acquire the lock' 'Another deployment' deploy "$bundle" "$sha" "$digest"
if ! wait "$first"; then
  tail -n 35 "$logs/fresh-deploy.log"
  fail 'Fresh deployment failed.'
fi
assert_ready "$sha"
[[ $(curl --noproxy '*' -sS --cacert "$config_dir/tls/root-ca.pem" -o /dev/null \
  -w '%{http_code}' -H 'Host: invalid.example' "$origin/api/health/ready") == 400 ]] ||
  fail 'Proxy requests with an unexpected origin reached a ready endpoint.'
printf '[PASS] fresh Linux deploy, HTTPS trust, revision and origin checks\n'

db 'if (db.getCollectionInfos({name:"families"})[0].options.validationAction !== "error") quit(1);
    const seed = {_id:ObjectId("66a000000000000000000001"), churchId:ObjectId(), code:"G2-SYNTHETIC",
      version:1, writeFence:0, areaId:null, createdAt:ISODate("2020-01-01T00:00:00Z"),
      updatedAt:ISODate("2020-01-01T00:00:00Z"), createdBy:ObjectId()};
    db.runCommand({insert:"families",documents:[seed],bypassDocumentValidation:true});
    db.idempotency_operations.dropIndex("operation_unique");
    db.idempotency_operations.createIndex({ownerId:1,method:1,routeKey:1,keyHash:1},{name:"operation_unique",unique:true});
    if (db.families.findOne({_id:seed._id, status:{$exists:false}}) === null) quit(1);'
"$controller" deploy "$candidate_bundle" "$candidate_sha" "$candidate_digest" > "$logs/legacy-deploy.log" 2>&1 ||
  { tail -n 35 "$logs/legacy-deploy.log"; fail 'Legacy deployment failed.'; }
grep -Fq 'Applied upgrades: upgradeOperationsV2, upgradeFamiliesP23.' "$logs/legacy-deploy.log"
assert_ready "$candidate_sha"
db 'const family = db.families.findOne({_id:ObjectId("66a000000000000000000001")});
    const validator = db.getCollectionInfos({name:"families"})[0].options.validator;
    const index = db.idempotency_operations.getIndexes().find(index => index.name === "operation_unique");
    if (family.code !== "G2-SYNTHETIC" || family.status !== "active"
      || family.createdAt.toISOString() !== "2020-01-01T00:00:00.000Z"
      || !validator.$jsonSchema.required.includes("status") || !index.partialFilterExpression) quit(1);'
"$controller" deploy "$candidate_bundle" "$candidate_sha" "$candidate_digest" > "$logs/repeat.log" 2>&1 ||
  { tail -n 35 "$logs/repeat.log"; fail 'Repeat deployment failed.'; }
grep -Fq 'Applied upgrades: none.' "$logs/repeat.log"
printf '[PASS] legacy migrations preserve fixture data, validators and indexes, and rerun skips upgrades\n'

db 'const result = db.runCommand({update:"families",updates:[{q:{code:"G2-SYNTHETIC"},
    u:{$set:{unsupportedLegacyField:true}}}],bypassDocumentValidation:true});
    if (result.ok !== 1 || result.nModified !== 1) quit(1);'
expect_failure 'unsupported data blocks migration' 'families require a supported migration' \
  deploy "$bundle" "$sha" "$digest"
[[ -f $state_dir/maintenance ]] && ! systemctl is-active --quiet "$app_unit" ||
  fail 'Migration failure did not leave the app stopped with a recovery marker.'
expect_failure 'pending recovery blocks retry' 'requires recovery' deploy "$bundle" "$sha" "$digest"
db 'db.rehearsal_after_failure.insertOne({createdAfterBackup:true});'
"$controller" recover > "$logs/migration-recovery.log" 2>&1 ||
  { tail -n 35 "$logs/migration-recovery.log"; fail 'Migration recovery failed.'; }
assert_ready "$candidate_sha"
db 'if (db.getCollectionInfos({name:"rehearsal_after_failure"}).length
    || !db.families.findOne({code:"G2-SYNTHETIC",unsupportedLegacyField:true})) quit(1);
    db.families.updateOne({code:"G2-SYNTHETIC"},{$unset:{unsupportedLegacyField:""}});'
printf '[PASS] recovery restores the pre-deployment database and prior release after migration failure\n'

mkdir -p "$override"
printf '[Service]\nExecStart=\nExecStart=/bin/false\n' > "$override/rehearsal-test.conf"
systemctl daemon-reload
expect_failure 'failed service health blocks release' 'starting and verifying the candidate release' \
  deploy "$bundle" "$sha" "$digest"
[[ -f $state_dir/maintenance ]] && ! systemctl is-active --quiet "$proxy_unit" ||
  fail 'Startup failure did not stop the proxy and retain the maintenance record.'
rm -- "$override/rehearsal-test.conf"
systemctl daemon-reload
"$controller" recover > "$logs/startup-recovery.log" 2>&1 ||
  { tail -n 35 "$logs/startup-recovery.log"; fail 'Startup recovery failed.'; }
assert_ready "$candidate_sha"
[[ ! -e $state_dir/maintenance ]] || fail 'Successful recovery did not clear the maintenance record.'
printf '[PASS] recovery restores the prior revision after a failed startup\n'
printf '[PASS] Linux deployment rehearsal complete.\n'
