# Launch checklist

## Must do before real families

- [ ] Phone verification by SMS. Today anyone can register with someone else's number, so confirm numbers in person before adding staff.
- [ ] Lawyer review of the privacy notice and terms (`apps/web/src/legal.tsx`), and add a company address and contact. Track the Data Protection and Right to Access Information Bill, 2026.
- [ ] Written agreement with each school on who holds and may use pupil data.
- [ ] Independent security test.
- [ ] Deploy (DEPLOY.md) with HTTPS, database backups and a tested restore: `mongodump --uri "$MONGODB_URI" --archive=backup.gz --gzip`
- [ ] Uptime and error alerts on `/health` and server logs.
- [ ] Test on low-cost Android phones over 2G/3G.

## Play Store

- [ ] Set `VITE_API_URL` and `VITE_PUBLIC_URL` to the live https address, `npx cap sync android`, then Android Studio > Generate Signed Bundle. Keep the signing key safe.
- [ ] Privacy URL `https://<site>/privacy`; account deletion is on the Account page. Complete the data safety form. Screenshots and description.

## Known limits

No online payments, SMS, WhatsApp or email. Multiple instances are supported but untested.
