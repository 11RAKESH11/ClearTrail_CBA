# ClearTrail demonstration deployment

The demonstration stack runs on Docker Compose with a loopback HTTPS listener, a Vite build served by Caddy, an Express API, a polling worker and PostgreSQL on a named volume. Use Docker Desktop or Docker Engine with the Compose plugin. Node.js 22 or later runs the backup and restore tools on the host.

## Start the demonstration

Copy `.env.demo.example` to `.env.demo`. Give each password and the JWT secret its own generated value. Keep this file with the team operating the local demonstration.

```powershell
Copy-Item .env.demo.example .env.demo
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
docker compose --env-file .env.demo -f docker-compose.demo.yml up --build -d --wait
```

The migration service applies the schema and seeds the demonstration users before the API and worker start. Their sign-in emails are `asha@demobank.test`, `teller@demobank.test`, `investigator@demobank.test`, `supervisor@demobank.test` and `admin@demobank.test`. Each uses `CLEARTRAIL_DEMO_PASSWORD`.

The default address is `https://localhost:5493`. Caddy uses its own local certificate authority. Export its public certificate and trust it on the machine used for the rehearsal, or pass it directly to a test client. Trust stores are managed separately on each host.

```powershell
docker compose --env-file .env.demo -f docker-compose.demo.yml cp proxy:/data/caddy/pki/authorities/local/root.crt ./cleartrail-demo-root.crt
curl.exe --ssl-revoke-best-effort --cacert ./cleartrail-demo-root.crt https://localhost:5493/api/v1/system/health
```

The API and worker connect as `cleartrail_app`. The migration service uses the database owner. The runtime role can read audit rows and insert an event through the audit trigger. PostgreSQL denies updates, deletes, truncation, and direct control of audit hash columns for that role.

Stop the stack with `docker compose --env-file .env.demo -f docker-compose.demo.yml down`. Its database and TLS volumes persist for the next rehearsal.

## Two-step sign-in

The codes of [two-step sign-in](two-step-sign-in.md) depend on the time. Let the host set its clock automatically.

The keys of the phones are encrypted with a key made from `CLEARTRAIL_JWT_SECRET`. A restored database needs the same secret, so keep it with the backups, but not in the same place. With another secret, codes from phones no longer work. Everybody can then sign in with a recovery code and set it up again.

If the only administrator has lost the phone and all recovery codes, turn it off for them in the database:

```powershell
docker compose --env-file .env.demo -f docker-compose.demo.yml exec db psql -U cleartrail_owner -d cleartrail_demo -c "delete from two_step_sign_in where user_id = (select id from users where email = 'admin@demobank.test')"
```

In the development version, use `docker compose exec db psql -U cleartrail -d cleartrail -c` with the same statement.

## Daily backup and audit checkpoint

Run the backup during each demonstration day, or have the host scheduler run it daily while the database is available. The optional argument selects the output directory. The default is `backups` in the repository root.

```powershell
node docker/demo/backup.mjs
```

Each successful run writes a PostgreSQL custom-format dump and an audit checkpoint containing the chain position and head hash. Both reflect the same PostgreSQL snapshot. Keep the dump and checkpoint together in a secure recovery location outside the PostgreSQL volume. A daily run gives a recovery point up to 24 hours old.

## Restore rehearsal

Use a new Compose project and an unused loopback port so the rehearsal cannot overwrite an existing database. The restore tool starts PostgreSQL, checks the target is empty, restores the dump in a single transaction and verifies the audit chain against the checkpoint if present.

```powershell
$env:COMPOSE_PROJECT_NAME = 'cleartrail-recovery'
$env:CLEARTRAIL_HTTPS_PORT = '5494'
$backup = Get-ChildItem ./backups -Filter '*.dump' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
node docker/demo/restore.mjs $backup.FullName
docker compose --env-file .env.demo -f docker-compose.demo.yml up --build -d --wait
```

Export the recovery stack’s TLS certificate as above, using a different output filename. Check its health endpoint and sign in at the recovery port. Verify the expected account or transaction and check audit verification. Record the restore duration printed by the script. The recovery target is 30 minutes.

Use `docker compose --env-file .env.demo -f docker-compose.demo.yml down` to stop the recovery project. Reset the PowerShell overrides with the following commands.

```powershell
Remove-Item Env:COMPOSE_PROJECT_NAME
Remove-Item Env:CLEARTRAIL_HTTPS_PORT
```

On other shells use their equivalent environment assignments. The backup and restore scripts read `.env.demo` by default. Set `CLEARTRAIL_DEMO_ENV_FILE` to use a different demonstration environment file.

### Recorded restore

On 3 December 2026, a fresh Compose project restored the demonstration dump in 11.3 seconds. The recovered database contained the teller deposit and customer transfer, and its audit chain matched the external checkpoint through entry 12.

On 4 December 2026, a fresh build verified the HTTPS certificate, the frontend content policy and the refusal of an untrusted request origin. A second disposable Compose project restored the two proof postings in 7.2 seconds and matched the external checkpoint through entry 5.

## Two-hour rehearsal

With the demonstration stack running, export its local CA certificate as described above. Keep the same Compose project and environment settings throughout the rehearsal. Run the following command alongside the PRD demo walkthrough and retain the output with the rehearsal record.

```powershell
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path ./cleartrail-demo-root.crt).Path
node docker/demo/rehearsal.mjs 7200 https://localhost:5493/api/v1/system/health
```

The checker verifies HTTPS health every 15 seconds and fails on a changed container ID, restart count, or start time. The walkthrough still needs an operator to record functional outcomes. Repeat the PRD walkthrough for the second clean rehearsal.
