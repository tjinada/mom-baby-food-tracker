# V2.3 workflow audit: implementation status

Branch `v2-refinement`. Brief: Food Tracker Workflow Audit (audit date December 10, 2026) and its V2.3 mockups.
Nothing here was deployed. No production record was read for writing, created, edited or deleted, and no data migration was run.
All writes in testing went to the in-memory mock server in `e2e/` with seed fixtures.

## Summary by recommendation

| ID | Status | What changed | Source paths | Reused |
|---|---|---|---|---|
| R01 Missing food inside the meal picker | Done | A search with no match now offers Scan package, Search USDA, Add food manually and Use as ingredient draft inside the same sheet. The query, the selected ingredients and their amounts are kept. A new food returns to the top of the list marked "Just added" with focus on its add button; it is not selected or logged automatically. Typed names are deduplicated and go into the meal as unresolved lines with unknown calories. | `packages/frontend/src/pages/LogMealPage.tsx` (AddIngredientSheet), `components/UsdaLookup.tsx` (new, body extracted from the Foods page sheet) | Existing `FoodForm`, package scanner, USDA sheet body, Sheet focus handling, unresolved-line handling |
| R02 Saved meal and repeat | Done | Saved-meal editor gained the "Typical prepared amount" field it was described as having, and no longer drops the amount when ingredients change. Repeat opens a new unsaved draft with a new client id: the measured prepared amount is copied and labelled, the eaten amount is empty, and a share-based source opens with no share chosen. Log is blocked until the portion is entered. The source meal is not touched. | `LogMealPage.tsx`, `pages/FoodsPage.tsx` | Existing `SavedMeal.yield`, draft storage, portion controls |
| R03 USDA energy validation | Done | See "Observed defect" below. Shared reader takes kcal only from entries whose unit says kcal, converts kJ only when the source says kJ (1 kcal = 4.184 kJ, stated), and flags missing, above 900 kcal per 100 g, kJ mismatch and macro mismatch. Flagged foods cannot be imported without the calories read from the label (0 to 900). The app never converts or corrects a flagged value. Hand-typed foods above 900 are refused; foods already stored above 900 are marked "Check calories" and left unchanged. | `packages/shared/src/energyCheck.ts` (new), `backend/src/modules/foods/usda.service.ts`, `foods.routes.ts`, `frontend/src/components/UsdaLookup.tsx`, `FoodForm.tsx`, `FoodsPage.tsx` | Existing USDA adapter, import route, Disclosure |
| R04 Allergen certainty | Done | Each logged line stores whether its tags were checked, guessed from the name, or unsure, as of the event. Editing a meal keeps the status of unchanged lines, and reviewing a food later does not upgrade old records. Chips say "suggested" or "checked" in words. "Contains:" became "Recorded allergen tags" with Checked and Suggested groups. Older entries show as "not recorded". | `shared/src/types.ts`, `engine.ts`, `allergens.ts`, `backend/.../entry.model.ts`, `frontend/src/components/ui.tsx`, `ExposureTimeline.tsx`, `LogMealPage.tsx`, `TodayPage.tsx`, `ReportPage.tsx` | Existing AllergenChips, allergen sheet |
| R05 Spoon convention | Documentation only | The US customary measures already in use (1 tbsp = 14.79 ml, 1 tsp = 4.93 ml) are stated in "How calculated" and in Settings, with the note that a 15 ml spoon holds about 1.4% more. No conversion was changed. | `frontend/src/lib/format.ts`, `SettingsPage.tsx`, `LogMealPage.tsx` | `VOLUME_ML` |
| R06 Visit summary period | Done | The report uses the same range and include-today choice as Insights (7, 14, 30, 90, all, custom). Preview, header, CSV rows, reactions and growth all use the same dates, and the CSV states the days in the period and the today rule. | `frontend/src/pages/ReportPage.tsx`, `InsightsPage.tsx` | `useInsightsScope`, `useRangeChoice`, `RangeControl` |
| R07 Prepared amount note | Done | One short status under the prepared amount (filled from ingredients, measured, copied, or "check"), with the longer explanation behind "Details". The eaten line reads "4 of 6 tbsp eaten · 66.7%". A measured amount is never replaced by the ingredient sum. | `LogMealPage.tsx` (PreparedNote) | Disclosure |
| R08 Known subtotal wording | Done | Removed claims that the true figure is higher. Text now says how much is missing is not known. Sources with nothing logged show "None logged", not 0%. | `pages/insights/Nutrition.tsx`, `ReportPage.tsx` | |
| R09 Quick log shortcuts | Done | The heading names what the shortcuts are ("Last bottle and saved meals" and variants). Saved meals say when they were last used and that they open a draft. | `components/QuickLog.tsx` | |
| R10 Food history (conditional) | Done, modest | Code inspection found no path from a food to the meals logged with it. Added a read-only history sheet per food (person filter, opens the day) and "Open that day" links on saved reactions only. No ranking and no nearby-reaction scoring. | `components/FoodHistory.tsx` (new), `backend/.../entries.routes.ts` (`GET /entries/food/:foodId`), `FoodsPage.tsx`, `ExposureTimeline.tsx`, `insights/Reactions.tsx` | Sheet, AllergenSummary |
| R11 Nursing timer, R12 Pouch shortcut | Not built | Excluded by the brief. | | |

## Observed defect fixed, and hypotheses rejected

**R03, observed.** Reproduced read-only with the generic query "oatmeal". USDA FoodData Central record 1995469 ("OATMEAL, Billion Bay") lists nutrient 1008 with unit KCAL as 1578 per 100 g. The same record gives 710 label calories for a 45 g serving, fat 6.67 g and carbohydrate 66.67 g per 100 g, and no kJ entry. The error is in the source record.

- Rejected: "the adapter reads kJ as kcal". The adapter read the value USDA labels as kcal.
- Rejected: "divide by 4.184 automatically". Nothing in the record says the value is kJ, so converting would be a guess. The value is flagged and the label value is required.
- Fixed: such a record could be imported with no warning. It is now held back.

**R02, observed.** The saved-meal editor had no prepared amount field although the saved-meal card pointed to one, and saving after an ingredient change dropped the stored amount. Repeat copied the eaten share. All three fixed.

**R06, observed.** The report had its own 7, 30, 90 day choice that always included today, so it could disagree with Insights. Fixed.

## Schema and API changes (all additive)

- `Entry.items[].allergenStatus`: optional enum `checked | guessed | unsure`. Old entries are not rewritten and read as "not recorded".
- `POST /foods/usda/:id/import` accepts optional `verifiedKcalPer100g` (0 to 900) and returns 422 when a flagged food is sent without it.
- `GET /foods/usda/:id` returns `energyFlags`, `energyNeedsReview` and source details; it no longer fails when energy is missing.
- New read-only `GET /entries/food/:foodId`.
- No migration. No change to stored calories, conversions or history.

## Privacy

The USDA lookup still sends only the typed search words (checked in the browser test by recording every request). The label service is reached only through the existing scanner and its disclosure. No meal draft, symptom, growth or history data is sent anywhere new.

## Validation gates

| Gate | Result |
|---|---|
| G01 Calculation trace | Unit tests in `packages/shared/src/audit.test.ts`: 4 of 6 is exactly 2/3, a measured 6 is not replaced by 6.08, formula in a bowl counts under formula, 14.787 ml per tbsp. Pass. |
| G02 Snapshots | Unit and browser tests: editing foods or recipes does not change logged entries; repeat leaves the source byte for byte unchanged. Pass on the mock server. |
| G03 Draft scope | Browser tests: a restored copy stays unanswered, a draft for another day says so and keeps its date, a baby draft is not offered on mom's form. Pass. |
| G04 Accessibility and layout | `e2e/audit.mjs` over 44 screens and sheets, dark at 320, 375, 390, 430 and light at 320, 390: 0 touch targets under 44 px, 0 contrast failures, 0 sideways overflow, 0 errors. The script's "unlabeled" count is inputs inside closed disclosure sections, as in earlier rounds. |

## Tests run

- `pnpm --filter @mbft/shared test`: 143 of 143 pass (34 new: `energyCheck.test.ts`, `audit.test.ts`).
- `tsc --noEmit` for frontend and backend: pass. Frontend production build: pass.
- `e2e/flows.mjs`: 414 checks pass, 0 fail, no console errors (about 100 new checks for R01 to R10 and G03).
- CSV export was exercised by downloading the file in the browser test and reading its rows.

## Not tested, and limits

- No real iPhone, Safari, VoiceOver or TalkBack. All browser checks ran in Chromium at simulated phone widths.
- Print and Save as PDF of the visit summary were not exercised.
- The backend routes were type-checked but not run against a real MongoDB; browser tests use the mock server, which mirrors the routes.
- Persistence across app restarts on a real device and offline retry were not exercised beyond the existing draft storage tests.
- USDA was called once, read-only, to reproduce R03. Label photo reading was not called.

## Screenshots

Real rendered states at 390 px, light and dark, in project files `ux-redesign/v2.3/`: R01 no match, R03 energy review, R02 repeat draft, R02 saved-meal yield, R07 and R04 portion and allergens, R06 visit summary, R09 quick log, R10 food history.
