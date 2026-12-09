# Mom & Baby Food Tracker

Installable PWA for logging what mom and baby eat, baby's reactions, and baby's daily calories against a target.
Same stack as TJ Book Requests v3: pnpm monorepo, React 18 + Vite + Tailwind + TanStack Query, Express + Mongoose, Docker.
Internal only: there is no login.

## What it does (phase 1)

- **Log a meal the way you text it.** Paste or type one ingredient per line:
  ```
  1 tbsp rice cereal
  3.5 tbsp formula
  1 tbsp almond butter
  1 tbsp water
  1 tbsp banana puree
  ```
  Handles ½ / 1/2 / 3.5, tbsp, tsp, cup, ml, oz, g, scoop, pouch, jar, "x with y" on one line, and a leading label like "Snack".
  Each line is matched to a food and its calories are worked out. Pick ¼ / ½ / ¾ / All (or a %) for how much was eaten.
- **Unknown food?** Tap the line: pick a food (the app remembers the word for next time), add it as a new food from its label, or type calories.
- **Formula:** "formula" means prepared formula (Formula, mixed). Use "formula powder" or "2 scoops formula powder" for dry powder. Set both from your tin in Foods.
- **Saved meals** for combos you repeat.
- **Nursing** by side and minutes, with an editable kcal-per-minute estimate.
- **Mom meals** with automatic allergen tags (soy, dairy, egg, wheat, gluten, peanut, tree nut, fish, shellfish, sesame, corn).
- **Reactions** with symptoms, severity, and what was eaten 2 to 48 hours before (window editable).
- **Today**: calorie ring vs target (default 850 kcal), 7-day average, timeline of baby and mom entries.
- **Foods**: edit starter foods, add your own, or import from the USDA FoodData Central database.
- **Label photos**: no barcode, or not in the databases? Photograph the nutrition facts and ingredients and Grok reads calories, serving size and allergens into a new food for you to check. Sign in once with your SuperGrok account under Settings > Label photos (or set `XAI_API_KEY` in `.env` for pay-per-use API access); the option is hidden until one is set up.
- **Barcode scanning**: scan a package from Foods, or from an unknown line while logging. Lookups use Open Food Facts first, then USDA branded foods. Scanned foods remember their barcode, so the next scan finds them instantly. The live camera needs the app opened over https (for example through a Cloudflare tunnel); over plain http you can take a photo of the barcode or type the digits.
- **Offline**: entries made without signal are queued on the phone and synced when back online.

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
packages/shared    types, meal text parser, food matching, calorie maths, allergen tags, starter foods
packages/backend   Express API: settings, foods (+USDA, barcode lookup), meals (parse, saved), entries, reactions, growth, summary
packages/frontend  React PWA: Today, Log (meal, nursing, reaction), Foods, Settings
```

## Next phases

2. Growth chart on the WHO curve and calorie trends.
3. Suspect foods: rank allergens by how often they come before reactions; elimination mode; pediatrician export.
4. Reminders, share-a-text-into-the-app, polish.
