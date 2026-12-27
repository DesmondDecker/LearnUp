# Security self-review

Done by the AI that wrote the code, so it is **not** an independent review. Commission one before holding real children's data.

## In place

Password hashing, rotating refresh tokens with reuse detection, role and school checks on each private route, student accounts limited to their own pages,
input validation, rate limits, upload type checks, audit log, no private data on lock screens, formula escaping in exported CSV.

## Added since

Staff must accept invitations. Parent codes expire after 14 days. Schools can reset only accounts that belong to them alone.
Optional (need settings): two-step sign-in (`REQUIRE_ADMIN_MFA=1` to insist), upload encryption (`FILE_KEY`), virus scanning (`CLAMD_HOST`), WhatsApp phone verification.
Audit entries are signed and copied to the server log: send that log to a separate service. Dependency checks run in CI and Dependabot.

## Open risks

1. Phone numbers are unverified until the WhatsApp settings are filled in. Accounts created before then stay unverified.
2. Two-step sign-in is optional by default.
3. Anyone with an unlocked, signed-in phone can read saved screens.
4. Encryption covers uploads only; database encryption depends on your host.
5. A deleted audit row is only noticeable by comparing with the external log copy.
6. No penetration test. Load testing has only been done on a development machine.
