# Mom & Baby Food Tracker

Installable PWA for logging what mom and baby eat, baby's reactions, and baby's daily calories against a target.
Same stack as TJ Book Requests v3: pnpm monorepo, React 18 + Vite + Tailwind + TanStack Query, Express + Mongoose, Docker.
Internal only: there is no login.

## What it does

Five tabs: **Today**, **Insights**, a centre **Log** button, **Foods** and **Settings**. The Log button opens a sheet with every kind of entry one tap away, for the day selected on Today.

- **Bottles**: expressed breast milk or prepared formula in ml or fl oz, with recent amounts, the amount offered, and the calories explained.
- **Nursing**: side and minutes. Calories are never worked out from minutes; a session counts as "unknown" unless a measured volume is entered.
- **Solid meals the way you text them.** One ingredient per line:
  ```
  2 tbsp rice cereal
  3.5 tbsp prepared formula
  1 tbsp banana puree
  ```
  Handles ½ / 1/2 / 3.5, tbsp, tsp, cup, ml, fl oz, g, scoop, pouch, jar, and a leading label like "Snack".
  Say how much of the mixed bowl was eaten as a fraction or as prepared and eaten amounts. A bottle given with the meal can have its own share.
- **Formula is never guessed.** "3.5 tbsp formula" asks whether it was prepared liquid or dry powder. Scoops mean powder; ml and fl oz mean prepared.
- **Unknown is not zero.** A food with no calories is shown as unknown, the meal and the day are marked incomplete, and averages say how many days they cover.
- **Saved meals** live under Foods > Meals, with an optional batch amount ("makes 6 tbsp") so a later log only needs the amount eaten.
- **Mom meals** with allergen tags that are marked as a guess until reviewed.
- **Reactions**: symptoms, a deliberately chosen severity, optional end time, and a time-ordered list of what was logged before, with the look-back window shown. It never names a cause.
- **Insights**: nutrition over 7, 30 or 90 days (gaps shown as gaps), reaction history, growth, and a **visit summary** to print, save as PDF or download as CSV.
- **Foods**: search, favourites, recent, USDA lookup with a preview before importing, barcode scanning, and a label-first form that converts "70 kcal per pouch (113 g)" for you.
- **Label photos**: take a photo of the nutrition facts and Grok reads it straight away into a new food for you to check. Sign in once with your SuperGrok account under Settings > Label photos (or set `XAI_API_KEY` in `.env`); the option is hidden until one is set up. Only the label photos are sent.
- **Barcode scanning**: lookups use Open Food Facts first, then USDA branded foods. The live camera needs https; otherwise take a photo of the barcode or type the digits.
- **Drafts and offline**: a half-typed meal or reaction is kept on the phone, and entries made without signal are queued and stored once.

The app is a logbook. It does not diagnose, suggest a calorie target, or work out percentiles.

Starter food values are typical approximations. Check the ones you use against your product labels in the Foods screen.

## Run with Docker (Unraid)

```bash
docker compose up -d --build
```

Open `http://<server-ip>:8093`, then "Add to Home Screen" on the phone.
Optional: put a free USDA key in a `.env` next to `docker-compose.yml` as `USDA_API_KEY=...`.

## Develop

```bash
pnpm install
cp .env.example .env        # needs a local MongoDB
pnpm dev                    # API on :5000, app on :5173
pnpm test                   # parser tests (shared) and API tests (backend, needs network to fetch a test MongoDB)
```

## Layout

```
packages/shared    types, meal text parser, food matching, the one calorie engine (engine.ts), day and range summaries, starter foods
packages/backend   Express API: settings, foods (+USDA, barcode lookup), meals (parse, saved), entries, reactions, growth, summary
packages/frontend  React PWA: Today, Insights (nutrition, reactions, growth, visit summary), Log (milk, nursing, meal, reaction), Foods, Settings
e2e                Browser tests against an in-memory mock API (see e2e/README.md)
docs/ux-redesign   Status of the 24-item UX redesign
```

## Next phases

1. Growth chart on the WHO curve (needs verified reference tables; deliberately not approximated).
2. Reminders and share-a-text-into-the-app.
