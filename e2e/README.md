# Browser tests

These run the built frontend against `mock-server.mjs`, an in-memory stand-in for the API on port 5099.
The mock uses the real calculation engine from `@mbft/shared`; only storage is faked. All data is fictional
("Kai"). The scripts reset and write data freely, so **never point them at a real server**.

```bash
pnpm --filter @mbft/shared build && pnpm --filter @mbft/frontend build   # from the repo root
cd e2e && npm install && npx playwright install chromium                  # once
npm run mock &                                                            # serves the app + mock API on :5099
TZ=America/Toronto npm test                                               # acceptance checks for the 24 UX items
TZ=America/Toronto npm run audit                                          # contrast, 44 px targets, overflow at 320/375/390/430
TZ=America/Toronto node shots.mjs dark 390                                # screenshots into ./shots
```

Set `CHROME_PATH` to use an installed Chrome instead of Playwright's Chromium. `TZ` should match the browser
time zone the scripts emulate (America/Toronto) so seeded days line up.

The mock does not replace the backend tests in `packages/backend/test`, which need a real MongoDB.
