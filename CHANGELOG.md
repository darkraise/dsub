# Changelog

All notable changes to dsub are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and dsub uses [Semantic Versioning](https://semver.org/).

A release is created automatically when a commit on `master` sets a new `version` in `package.json`. The section below with that version becomes the release notes. See [CONTRIBUTING.md](CONTRIBUTING.md#releases).

## [Unreleased]

## [1.3.0] - 2026-12-15

### Added

- About 250 more service templates, for 314 in all: streaming, music, games, news, AI tools (chat, coding, image, video, 3D such as Meshy and Tripo, voice and API credits), design, hosting, security, storage, learning, finance, delivery, dating and regional services from China and Vietnam. Logos missing from Simple Icons are bundled as single-colour marks, still offline.

### Changed

- Templates now use the default categories (Music, News, Games, Software, Education and so on), so picking Spotify, Steam or Figma also picks a matching category.
- A service name matches a template on whole words: "Boxing club" no longer gets the Box logo, while "Spotify Family" still gets Spotify's.
- Logos on a light brand colour are drawn dark so they stay readable.

## [1.2.0] - 2026-12-15

### Added

- `edge` and `sha-<commit>` container images are published on every push to `master`.
- A [user guide](docs/guide.md) with the detailed behaviour of each screen. The README is now a short overview.
- The service template in **Add subscription** can be searched: type to narrow the list, then pick with the mouse or the arrow keys and Enter.

### Fixed

- The number fields in **Settings → Data** (chunk size) and **Notifications** (days in advance) drew a second, clipped border inside the field.
- The highlight of the selected theme in **Settings → General** sat a few pixels to the left of its option.

## [1.1.0] - 2026-12-14

### Added

- Backups and imports are uploaded in chunks no larger than the upload chunk size (**Settings → Data**, default 8 MiB), so each request fits a reverse proxy's body limit. A restore uploads the file once.

### Changed

- Delivery channels (SMTP, Telegram, webhook, Discord, ntfy, Gotify) are set under **Notifications → Connections**, and the TianAPI key under **Settings → Currency**. Saved secrets are encrypted at rest and never shown again.
- Session cookies are `Secure` when the request arrived over HTTPS. Behind a proxy, set `TRUST_PROXY` and forward `X-Forwarded-Proto`.

### Removed

- `BASE_CURRENCY` and `SESSION_COOKIE_SECURE` are no longer read.

### Upgrading

On first start, existing `EMAIL_*`, `TELEGRAM_BOT_TOKEN`, `WEBHOOK_URL`, `DISCORD_WEBHOOK_URL`, `NTFY_*`, `GOTIFY_*` and `TIANAPI_KEY` values are copied into Settings once. Later starts ignore them. Set `DSUB_SECRET_KEY` (at least 16 characters) to choose the encryption key. Otherwise `secret.key` is generated beside the database.

## [1.0.0] - 2026-12-14

First release of dsub, with container images for `linux/amd64` and `linux/arm64`. See [deploy/README.md](deploy/README.md) for running it with Docker Compose behind a reverse proxy.

[Unreleased]: https://github.com/darkraise/dsub/compare/v1.3.0...HEAD
[1.3.0]: https://github.com/darkraise/dsub/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/darkraise/dsub/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/darkraise/dsub/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/darkraise/dsub/releases/tag/v1.0.0
