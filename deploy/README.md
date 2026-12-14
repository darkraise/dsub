# Deploying dsub with Docker Compose

This folder runs a published dsub image behind a reverse proxy that you operate. Images are built for `linux/amd64` and `linux/arm64` and published to GitHub Container Registry and Docker Hub on each GitHub release.

## Publish an image

1. In the GitHub repository settings, add the Actions secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`. Create the token in Docker Hub with read and write access. The image is always named `dsub`: `ghcr.io/<repository owner>/dsub` and `docker.io/<DOCKERHUB_USERNAME>/dsub`.
2. Publish a GitHub release with a semantic version tag such as `v1.0.0`. The workflow runs the tests and the production build, then pushes `1.0.0`, `1.0`, `1` and, for stable releases, `latest`. Prereleases receive only the full version tag. A major-version tag is skipped for `0.x` releases.
3. A new GHCR package starts private, and its visibility can only be changed on the package page. After the first release, open the package from the repository's **Packages** list, choose **Package settings → Change visibility → Public**. Otherwise, run `docker login ghcr.io` on the server with a token that has `read:packages`. Docker Hub creates the repository on the first push with your account's default visibility.

## First start

1. Copy `compose.yaml`, `.env.example` and `backup.sh` to a folder on the server, for example `/opt/dsub`.
2. `cp .env.example .env && chmod 600 .env`. Set `DSUB_IMAGE` and `DSUB_VERSION`.
3. Set the owner with `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH`. **Keep the hash in single quotes.** Compose expands `$` in `.env`. An unquoted hash is cut short, and dsub then stops at startup with `Invalid bcrypt hash.` Without an owner, the first visitor can create one.
4. `docker compose up -d`, then `docker compose ps` until the service shows `healthy`.
5. Point the proxy at `127.0.0.1:3001`, then open the site over HTTPS and sign in.

## Reverse proxy requirements

- Terminate HTTPS. Session cookies are `Secure` by default (`SESSION_COOKIE_SECURE=true`). They are not sent over plain HTTP.
- Forward the original `Host` header. API requests whose `Origin` does not match `Host` are rejected with 403.
- Set `X-Forwarded-For`. With `TRUST_PROXY=1`, dsub takes the client address from the last hop, and the login rate limit applies to each client. Only the proxy may reach the published port. Keep `BIND_ADDRESS=127.0.0.1` when the proxy runs on the same host. Use the number of proxies when several are chained. If `X-Forwarded-For` is ignored, all clients share one limit of 10 login attempts a minute.
- Allow request bodies of up to 128 MiB on the restore routes, `/api/restore` and `/api/restore/preview`, or across the site.

nginx example:

```nginx
location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 128m;
}
```

Caddy and Traefik forward `Host` and `X-Forwarded-For` by default. If the proxy runs in Docker, remove `ports:` and attach the service to the proxy's network. The commented lines in `compose.yaml` show how. dsub then listens on port 3001 of that network.

## Backups

`./backup.sh` copies the whole installation online: workspace, accounts, sessions and API keys. The copy goes to `./backups`, is checked with `PRAGMA integrity_check`, and the newest 14 copies are kept. Schedule it from cron and copy `backups/` off the server. Backups are unencrypted and contain password hashes, so protect them like `.env`.

Restore a backup:

```sh
docker compose stop dsub
docker compose run --rm --no-deps --entrypoint ls dsub /app/data
docker compose run --rm --no-deps -v "$PWD/backups:/restore:ro" --entrypoint cp dsub \
  /restore/<file>.sqlite /app/data/dsub.sqlite
docker compose up -d
```

A clean stop leaves only `dsub.sqlite` in the listing. If `dsub.sqlite-wal` or `dsub.sqlite-shm` remain after a crash, delete them before copying. Otherwise SQLite applies the old journal to the restored file.

The in-app snapshot under **Settings → Data** covers workspace records only.

## Upgrade and roll back

1. Run `./backup.sh`.
2. Set the new `DSUB_VERSION` in `.env`.
3. `docker compose pull && docker compose up -d`.

dsub upgrades the database schema when it starts, and the schema cannot be downgraded. To roll back, restore the backup taken before the upgrade, then start the previous version.

## Hardening in compose.yaml

The container runs as the unprivileged `node` user on a read-only root filesystem, with all Linux capabilities dropped and privilege escalation blocked. Only the data volume and a 512 MiB `/tmp` are writable. Memory is capped at 1 GiB and processes at 200. Logs rotate at 5 × 10 MB. Raise `mem_limit` if large restores fail.
