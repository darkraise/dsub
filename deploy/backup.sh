#!/bin/sh
# Online backup of the whole dsub installation (workspace, accounts, sessions, API keys).
# Run from this folder, for example nightly from cron:
#   15 3 * * * cd /opt/dsub && ./backup.sh >> backup.log 2>&1
# Environment: BACKUP_DIR (default ./backups), KEEP (number of backups kept, default 14).
set -eu

dir=${BACKUP_DIR:-./backups}
keep=${KEEP:-14}
mkdir -p "$dir"
umask 077
target="$dir/dsub-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
trap 'rm -f "$target.partial"' EXIT

# SQLite's online backup API gives a consistent copy while the server keeps running.
docker compose exec -T dsub node -e '
const { DatabaseSync, backup } = require("node:sqlite")
const { mkdtempSync, readFileSync, rmSync } = require("node:fs")
const { join } = require("node:path")
const tmp = mkdtempSync("/tmp/dsub-backup-")
const file = join(tmp, "backup.sqlite")
const source = new DatabaseSync(process.env.DATABASE_PATH, { readOnly: true })
backup(source, file)
  .then(() => {
    source.close()
    const copy = new DatabaseSync(file, { readOnly: true })
    const result = copy.prepare("PRAGMA integrity_check").get().integrity_check
    copy.close()
    if (result !== "ok") throw new Error("Integrity check failed: " + result)
    process.stdout.write(readFileSync(file))
  })
  .finally(() => rmSync(tmp, { recursive: true, force: true }))
  .catch((err) => { console.error(err.message); process.exitCode = 1 })
' > "$target.partial"

mv "$target.partial" "$target"
echo "Saved $target ($(wc -c < "$target") bytes)"

# Keep the newest $keep backups.
ls -1t "$dir"/dsub-*.sqlite 2>/dev/null | tail -n +"$((keep + 1))" | while read -r old; do rm -f -- "$old"; done
