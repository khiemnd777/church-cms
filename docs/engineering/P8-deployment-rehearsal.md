# Package 2 deployment rehearsal

Use this runbook on a dedicated disposable Linux VM or fresh GitHub-hosted runner with synthetic data. The rehearsal uses the existing Bun application and database schema checks. The VM runs Nginx and Bun as systemd services, with MongoDB and Redis in a dedicated Docker Compose project. The proxy and all published service ports bind to loopback. The routine stops the proxy and Bun during database maintenance.

## Configuration and prerequisites

Prepare Linux with systemd as PID 1, a local Docker Engine with Compose, Bun `1.3.1`, Nginx, Python 3.12 or later, OpenSSL, curl, Git, GNU tar, and util-linux. If installing Nginx starts its default service, stop that service on the disposable host before bootstrapping. The rehearsal owns its own Nginx unit and settings.

The CI and rehearsal Compose commands apply [the MongoDB limit override](../../compose.mongo-limits.yaml). It requests a per-container open-file limit of 64,000. If Docker cannot apply this limit, use a Docker host that supports it before retrying.

On a 5 GiB rehearsal VM, put the checkout and build output on disk and run TypeScript builds sequentially. In verification, the kernel stopped a concurrent typecheck and a repeat build had insufficient memory after dependencies accumulated on `/tmp` mounted as `tmpfs`.

| Resource | Rehearsal value |
| --- | --- |
| HTTPS endpoint | `https://localhost:28444`, with the Bun upstream on `127.0.0.1:28443` |
| MongoDB and Redis | `127.0.0.1:28119` and `127.0.0.1:6491`, under `church-cms-rehearsal` |
| MongoDB database and volume | `church_cms_rehearsal` and `church-cms-rehearsal_mongo_data` |
| Host configuration | `/etc/church-cms-rehearsal`, including a private `runtime.env` with a generated CSRF key and a local CA |
| Releases, backups, and recovery state | `/var/lib/church-cms-rehearsal` |

Treat this host as dedicated to the rehearsal. Verify that the ports and directory names are available before provisioning. Keep local development, CI, and any production configuration separate. The bootstrap command creates a dedicated account, installs the two units, and initializes the private environment. The application and proxy units start when directed by the deploy command. Follow the manual deploy or recovery procedure after a host reboot.

## Package, bootstrap, deploy

1. In the repository, package the intended Git commit. The command archives the selected commit, runs the shared CI suite, and packages the resulting build with the API, dependency lockfile, migration entry point, and full Git SHA. It emits the tarball and a separate file containing its SHA-256 digest. Commit selection uses the Git snapshot, so working-tree edits are excluded. Run on Linux for the rehearsal and use the intended artifact digest from the build output.

   ```sh
   sha=$(git rev-parse HEAD)
   bun run rehearsal:package output/rehearsal "$sha"
   ```

2. On the isolated host, bootstrap from the repository checkout and transfer the artifact and its digest to that host. `bundle` in the next command is the path to the transferred tarball. Keep the selected Git SHA and expected digest from the build step.

   ```sh
   sudo bash deploy/rehearsal/bootstrap.sh --isolated-linux "$(command -v bun)"
   ```

3. Deploy and verify the release. The deploy acquires the host lock, checks configuration, verifies the artifact, installs production dependencies from the frozen lockfile as the service user, drains the app, verifies a MongoDB archive, and runs the schema update before serving traffic. Success requires the exact SHA through HTTPS readiness and an HTML sign-in page through the proxy.

   ```sh
   bundle="output/rehearsal/church-cms-$sha.tar.gz"
   sudo /etc/church-cms-rehearsal/rehearse.sh deploy "$bundle" "$sha" "$(cat "$bundle.sha256")"
   sudo curl --noproxy '*' -fsS -D - --cacert /etc/church-cms-rehearsal/tls/root-ca.pem \
     https://localhost:28444/api/health/ready
   ```

Repeat with the same artifact to verify that completed migrations are skipped. Build a new artifact for a different source revision. An installed SHA is tied to its original digest. Each deploy retains its backup because recovery may need it. Scope any later data cleanup to this dedicated VM.

## Recover a failed deployment

When a failed deploy reports a pending maintenance record, inspect both service journals before recovery:

```sh
sudo journalctl -u church-cms-rehearsal -u church-cms-rehearsal-proxy -n 80 --no-pager
sudo /etc/church-cms-rehearsal/rehearse.sh recover
```

Recovery verifies the saved checksum and reads the archive with `mongorestore --dryRun` before any restore. It replaces the **dedicated synthetic rehearsal database** with the exact pre-deploy snapshot. Data written to that database after the snapshot will be lost. It then verifies the previous release through the proxy. If the operation was the first deployment, recovery restores the pre-deploy database and leaves the app stopped. A failed recovery keeps the maintenance record and backup for a retry. Archives and release digests are retained on the rehearsal host. Keep them separate from production retention and storage.

## Run the acceptance suite

On a freshly bootstrapped VM, run the acceptance script instead of the single deploy command. It seeds synthetic records and deliberately triggers a migration error and an app startup error. For a two-revision check, append a second `bundle sha digest` triplet built from another commit.

```sh
sudo bash deploy/rehearsal/verify.sh "$bundle" "$sha" "$(cat "$bundle.sha256")"
```

The manual [GitHub Actions rehearsal](../../.github/workflows/deployment-rehearsal.yml) provisions a disposable Linux runner and calls this same suite with the workflow commit. Use its run output to confirm the artifact revision, configuration checks, migrations, failure handling and recovery. The rehearsal consumes only synthetic credentials generated inside its runner.
