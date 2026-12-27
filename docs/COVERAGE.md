# Coverage of the LearnUp specification

Working (API tested; main screens clicked through): accounts and roles, school directory, three child pathways, documents, admissions, student IDs and logins,
classes, attendance, results, transfers, fees and recorded payments, term lists, shop, calendar, transport, platform administration.
Working, API tested only: photos and logos, previous-school records, billing, staff removal, student correction and withdrawal, fee cancellation, sales report.

## Partial

- Payments: recorded by hand; no online provider, webhooks, refunds through a provider or direct settlement.
- Notifications: in-app and web push; no WhatsApp, SMS, email, delivery reports, retries or editable templates.
- Sign-in: no OTP or phone verification; password reset is by support code.
- Admissions: classes, questions, document count, deadline and fee are configurable; age rules are not.
- Academics: terms, streams and exam timetables are set up.
- Website tool: one page per school with headline, sections, photos and dates; no custom domains or themes.
- Alerts: in-app badge and list, web push with retry, and Android background checks about every 15 minutes (no Firebase). Real-device delivery not yet tried; the Android code is compiled by the GitHub workflow, which has not been run.
- Offline reading shows screens already opened; attendance can be queued, other changes cannot.
- Report cards and ID cards print from the web only.
- Files are in MongoDB or on a disk volume, not cloud object storage. No job queue.
- The main long lists are paged; a few short ones are capped.

## Missing

Subscription plans with automatic charging.
