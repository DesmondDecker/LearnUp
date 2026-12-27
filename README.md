# LearnUp

Install once: `npm install` (Node 20.19+).

## Try it (no database to install)

1. `npm run local` — API with a temporary database. The first run downloads MongoDB; data is lost on stop.
2. `npm run web` — second terminal, open http://localhost:5173
   To get the verify screen: start with `ADMIN_PHONE=+23276000000 npm run local`, then register that number and reload.

## Automated test

`npm test`

## Android app (needs Android Studio)

1. Keep `npm run local` running.
2. `npm run android`, then `npm run android:open` and press Run on an emulator.
   On a real phone, replace `10.0.2.2` in the `android` script (apps/web/package.json) with your computer's Wi-Fi IP.

## Release build

Set `VITE_API_URL=https://your-api` and run `npm -w apps/web run build`, then `npx cap sync android` in apps/web without `CAP_DEV`.

Browser tests: `npx playwright install chromium`, then `npm run test:ui`. Format code: `npm run format`.
