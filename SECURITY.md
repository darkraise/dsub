# Security policy

dsub stores financial records, account passwords and delivery credentials, so security reports are taken seriously.

## Supported versions

Security fixes are released for the latest minor version. Upgrade to the newest release before reporting, if you can.

| Version | Supported |
| --- | --- |
| 1.1.x | Yes |
| < 1.1 | No |

## Reporting a vulnerability

**Please do not open a public issue, discussion or pull request for a vulnerability.**

Report it privately through [GitHub's private vulnerability reporting](https://github.com/darkraise/dsub/security/advisories/new). Include:

- the affected version or commit,
- how dsub was deployed (published image, Compose from source, or Node.js, and any reverse proxy),
- steps to reproduce, and what an attacker gains.

You should receive an acknowledgement within 7 days. Once the issue is confirmed, a fix is prepared in a private fork and released, followed by a published advisory. You will be credited unless you prefer otherwise.

## Scope

In scope: the dsub server and interface, the Docker image and the files in `deploy/`.

Out of scope:

- Installations reachable by others before an owner was created. The first visitor to an unconfigured installation can create the owner. This is documented, and `ADMIN_USERNAME` with `ADMIN_PASSWORD_HASH` prevents it.
- Access by anyone holding a valid calendar feed link or API key. Both grant read access by design and can be revoked.
- Problems that need an attacker to already control the server, the database file or `.env`.
- Vulnerabilities in dependencies with no demonstrated effect on dsub. Report those upstream.

## Hardening

See [Deploying dsub](deploy/README.md) for reverse proxy requirements, the container hardening in `deploy/compose.yaml`, and how to protect backups.
