# Deploy

1. Use a managed MongoDB replica set (for example Atlas) with backups on; test a restore.
2. Set `MONGODB_URI`, `JWT_SECRET` (32+ random characters), `WEB_ORIGIN` (the public https URL), `TRUST_PROXY=1`.
3. `docker build -t learnup . && docker run -p 4000:4000 --env-file prod.env learnup`, behind an HTTPS proxy. `/health` returns 200 when the database is connected.
4. Register your account, then set `platformAdmin: true` on it in the database.
5. Several instances can share one database. If you set `FILES_DIR`, they must share that volume, and it needs backing up too.

Before launch: privacy policy and parental consent wording, an independent security review (this is children’s data), load testing, and error monitoring.
