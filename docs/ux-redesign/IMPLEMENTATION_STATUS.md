# UX redesign: implementation status

Branch `ux-redesign` (based on `qa-polish`). Last updated 2026-12-09.

Sources: `Food_Tracker_Coding_Brief.md` (functional backlog, 24 items), `Baby_Food_Tracker_UX_Mockups.pdf` (primary visuals, dark), `Food_Tracker_Mobile_Mockups.pdf` (secondary workflows).

## How to read the status column

- **Verified**: implemented, covered by unit tests in `packages/shared` and/or browser checks in `e2e/flows.mjs`, and those pass.
- **Verified, with limits**: as above, but part of the item was deliberately left out or could only be checked partly. The limit is stated.

Two limits apply to **every** item that touches the server and are not repeated in each row:

1. **The backend has not been run against a real MongoDB in this work.** The development container could not start one. Backend code type-checks, and `packages/backend/test/api.test.ts` was updated and extended, but those tests were **not executed**. Browser checks ran against `e2e/mock-server.mjs`, which uses the real shared calculation engine but fakes storage and request validation. Run `pnpm --filter @mbft/backend test` on a machine with MongoDB before deploying.
2. **No real phone was used.** All layout checks are Chrome with simulated viewports (320, 375, 390, 430 px wide). Safe-area insets, the on-screen keyboard, the camera and the print dialog were not exercised on a device.

## Commits

The work is in five local commits grouped by phase. The screens were written together and validated together at the end, so **only the last commit is a tested build**; the earlier ones are a reading aid and do not each compile on their own.

## Validation run (2026-12-09)

| Check | Result |
| --- | --- |
| `pnpm --filter @mbft/shared test` | 94 of 94 pass (50 engine tests) |
| `pnpm --filter @mbft/shared build`, `pnpm --filter @mbft/frontend build` | pass |
| `tsc --noEmit` for frontend and backend | pass |
| `e2e/flows.mjs` (acceptance checks, mock API) | 252 of 252 pass, no console errors |
| `e2e/audit.mjs` (24 screens and sheets; dark at 320/375/390/430, light at 320/390) | 0 contrast failures (WCAG AA), 0 horizontal overflow, 0 touch targets under 44 px after one fix. The script also reports "unlabeled" inputs inside the closed Advanced section of the food form; these are false positives (the labels exist but are hidden with the section). |
| `packages/backend/test/barcode.test.ts` (scan mapping, no database) | 4 of 4 pass |
| `packages/backend/test/usda.test.ts` (retries when USDA answers 400 or 5xx, USDA replaced by a stand-in) | 4 of 4 pass |
| `packages/backend/test/label.test.ts` (label photo reading and retries, Grok replaced by a stand-in) | 7 of 7 pass |
| `packages/backend/test/api.test.ts` | **not run** (needs MongoDB) |

## Starting point (before this work)

06, 07 and 14 were partly done by the earlier QA pass. Saved meals existed as text only, listed at the bottom of Foods. There was no Insights screen, no history, no export; growth was a form inside Settings; there was no nursing screen. "formula" silently matched prepared formula, unknown calories were stored as 0, volume units fell back to a density of 1 g/ml, and a meal had a single share eaten.

## The 24 items

| ID | Recommendation | Pri. | Status | Migration |
| --- | --- | --- | --- | --- |
| 01 | Formula: prepared vs powder is never guessed | P0 | Verified | none |
| 02 | Unknown calories are not zero | P0 | Verified | none |
| 03 | Consumption groups (bowl vs separate feed) | P0 | Verified | none |
| 04 | Explain every calculation | P0 | Verified | none |
| 05 | Reaction exposure window is visible and honest | P0 | Verified | none |
| 06 | Modal focus management | P0 | Verified | none |
| 07 | Button and text contrast | P0 | Verified | none |
| 08 | Quick-log path from anywhere | P1 | Verified | none |
| 09 | Milk modes: bottle, formula, nursing | P1 | Verified | none |
| 10 | Saved meals have a home | P1 | Verified | none |
| 11 | Batch yield: prepared vs eaten | P1 | Verified | none |
| 12 | One food lookup, explicit import | P1 | Verified | none |
| 13 | Simpler food creation | P1 | Verified | none |
| 14 | Camera-unavailable states | P1 | Verified, with limits | none |
| 15 | Maternal allergen review | P1 | Verified | none |
| 16 | Severity is a deliberate choice | P1 | Verified | none |
| 17 | Missing logs are not an unmet target | P1 | Verified | none |
| 18 | Growth out of Settings | P2 | Verified, with limits | none |
| 19 | History and insights | P2 | Verified | none |
| 20 | Date navigation and one-handed use | P2 | Verified | none |
| 21 | Typography, semantics, touch targets | P2 | Verified, with limits | none |
| 22 | Save reliability and drafts | P2 | Verified | index (automatic) |
| 23 | Empty and loading states | P2 | Verified | none |
| 24 | Visit summary export | P2 | Verified, with limits | none |

Priorities are the phase order from the brief (phase 1 = P0, phases 2 and 3 = P1, phases 4 to 6 = P2).

"Migration: none" means new fields are optional and old records are read through helpers (`itemKnown`, `entryStatus`, `entryKcalBy`, `foodCategory`, `foodPrep` in `packages/shared/src`) that infer the missing values. No script rewrites existing data. The one schema change that MongoDB applies by itself is a unique partial index on `clientId` for entries and reactions (item 22); it only covers documents that have a `clientId`, so existing records are unaffected.

### Details

**01 Formula.** `formulaIntent()` in `shared/src/calories.ts`: scoops mean powder, ml / l / fl oz mean prepared, anything else (tbsp, tsp, cup, g) is ambiguous and the line gets the problem `needs_prep`. The meal form shows "Prepared (liquid)" and "Dry powder" buttons, shows no total and refuses to save until one is chosen. The word "formula" is never stored as an alias. Foods carry `category` and `prep`. Files: `shared/src/calories.ts`, `engine.ts`, `builtinFoods.ts`, `frontend/src/pages/LogMealPage.tsx`, `components/FoodForm.tsx`. Tests: engine tests "audit 01", flows "01". Acceptance: 3.5 tbsp prepared = 35 kcal, 3.5 tbsp powder = 143 kcal, 2 scoops = 89 kcal without asking. Remaining: none.

**02 Unknown is not zero.** Items carry `kcalKnown`; entries carry `kcalStatus` (complete / partial / unknown) and `unknownCount`. The server rejects a baby meal with unknown items unless the request carries `acknowledgeUnknown`, which the form sends only from the button labelled "Save with unknown calories". No density of 1 is assumed: a volume unit needs the food's density or a weighed spoon; a count unit needs the food's own weight; otherwise the line is unknown and the form asks. Files: `shared/src/engine.ts`, `calories.ts`, `types.ts`, `backend/src/modules/entries/*`, `LogMealPage.tsx`, `TodayPage.tsx`. Tests: engine "audit 02", flows "02". Remaining: none.

**03 Consumption groups.** `Entry.groups[]`: one `bowl` group plus one `separate` group per separate feed; each item points at its group. A line is moved between bowl and separate from its detail sheet. Eaten greater than prepared is rejected with a message, never clamped. Old entries with a single `fractionEaten` read as one group. Tests: engine "audit 03", flows "03", "03b".

**04 Explanations.** `explainKcal()` returns the steps from the frozen basis (amount x grams per unit, x kcal per 100 g, x share eaten). "How calculated" is on the meal form and the milk form. Values are full precision; rounding happens only in `lib/format.ts`. Estimates are labelled "typical value". Tests: engine "audit 04", flows "04".

**05 Exposure window.** `classifyExposures()` in `shared/src/summary.ts`; `components/ExposureTimeline.tsx`. The reaction screen states the window in clock times, says when recent hours are left out and how to include them for this view (the saved setting is not changed), lists baby and mom entries with elapsed time, and ends with "Timing alone does not establish a cause". The server returns everything from the far edge of the window to the onset. Tests: engine "audit 05", flows "05+16".

**06 Dialogs.** `components/modal.ts` (`useModal`): focus moves in, Tab and Shift+Tab are trapped, the page behind is `inert`, Escape closes, focus returns to the opener, background scroll is locked, stacked dialogs work. Used by every sheet and by the confirm dialog. Tests: flows "06" (30 Tab presses stay inside).

**07 Contrast.** Semantic CSS variables in `frontend/src/index.css` for both themes, mapped in `tailwind.config.js`. Primary button #0369A1 with white text. `e2e/audit.mjs` computes contrast for every visible text node: 0 failures in dark and light.

**08 Quick log.** Centre Log button in `components/Layout.tsx` opens `components/QuickLog.tsx`: breast milk, formula, nursing, solid meal, saved meal, mom meal, reaction, weight, plus recent shortcuts that open a prefilled draft. Opening the sheet or a shortcut saves nothing. Old `/log` and `/log/nursing` links redirect. Tests: flows "06", "08+20".

**09 Milk modes.** `pages/LogMilkPage.tsx`: Breast milk / Formula / Nursing tabs, stepper, ml and fl oz switch that keeps the exact quantity (120 ml to 4.06 fl oz and back to 120), recent amounts, optional amount offered, calorie preview. Nursing stores side and minutes and no calories; calories appear only when a measured volume is entered. The old per-minute estimate is no longer used for new entries. Tests: engine "audit 09", flows "09". Note: this reverses the earlier decision to have no nursing screen, because the brief asks for one.

**10 Saved meals.** Foods > Meals: cards with ingredients, who it is for, batch amount, Use / Edit / Duplicate / Delete, and a form for a new recipe. Using a meal opens a draft for the day selected on Today; nothing is logged until Log is pressed. Files: `pages/FoodsPage.tsx`, `backend/src/modules/meals/*`. Tests: flows "10+11".

**11 Batch yield.** `SavedMeal.yield` prefills "Prepared"; the parent enters "Eaten" in the same unit; the share is the ratio. Both amounts are stored on the entry with `wholeKcal`. Tests: engine "audit 11", flows "10+11".

**12 Lookup and import.** One search box in Foods. With no local match it offers USDA (the words carry over), scan, or add by hand. A USDA result opens a read-only preview (`GET /foods/usda/:fdcId`, new); the food is created only by "Import this food". Lookup failures show the reason and a retry. Tests: flows "12+13".

**13 Food creation.** `components/FoodForm.tsx`: name, type, and calories as printed ("70 kcal per 1 pouch, 113 g"). The per-100 g value and the unit weight are shown live and stored at full precision, with the label kept in `Food.label`. A liquid given per volume is kept per 100 ml. Everything else is under Advanced. Tests: flows "12+13".

**13, added 2026-12-09: calories per pouch or container.** Many pouches print "120 kcal per 1 pouch (128 mL)" and no weight. The form now accepts that as printed. The food stores `perUnit` (kcal for one pouch, and its ml when given) with `noWeightBasis: true`; `kcalPer100g` is stored as 0 and is never used for such a food. One pouch or a fraction of it is exact. Spoons and ml are worked out as a share of the pouch volume when it is known. An amount in grams stays unknown and the meal screen asks for the pouch weight; once it is given, grams work and the pouch total does not change. A shortened name ("veggie beef bolognese" for "Veggie beef bolognese pouch") now matches when every written word is in the name and no other food fits equally well; when two fit, the line asks. Files: `shared/src/calories.ts`, `types.ts`, `components/FoodForm.tsx`, `pages/FoodsPage.tsx`, `pages/LogMealPage.tsx`, backend food and entry models and the food route. Tests: engine "calories per pouch or container", flows "13b". 

**13 and 14, added 2026-12-09: scans carry serving values.** A scanned product now carries `kcalPerServing`, `servingMl` and `kcalPer100ml` next to the weight fields, and the form opens on "From the label" with them filled in (`shared/src/product.ts`, `backend/src/modules/foods/barcode.service.ts`, `label.service.ts`, `components/BarcodeScanner.tsx`). A serving in ml is kept as a volume; before this, Open Food Facts servings and label-photo servings in ml were read as grams. The form states where scanned values came from and asks for them to be checked. Limit: this only helps when the source has the data. The Open Food Facts record for the Baby Gourmet bolognese pouch (checked 2026-12-09) has no serving information and lists 100 kcal per 100 g, which does not match the package (120 kcal per 128 mL pouch), so that product still needs the label typed or photographed. The label-photo path was not run against xAI here.

**14 Camera states.** `components/BarcodeScanner.tsx`: the camera starts only on tap; unsupported, permission denied, failed to start, no barcode in photo, product not found and lookup error each have their own message and a way forward. Limit: only the "could not start" and "not found" paths ran in the test browser; permission-denied and a real scan need a phone.

**15 Maternal allergens.** Mom meal items store `allergensInferred`, `allergensReviewed`, `allergensUnsure`; guessed tags are drawn dashed and labelled as a guess, confirmed ones with a tick. Foods have "I checked these against the ingredients list". Tests: flows "15".

**16 Severity.** No default; saving without choosing is refused with a message. 1 to 5 kept, with words (`SEVERITY_LABELS`) and the note that it is the parent's own description. "Other" needs a description. Optional end time. Tests: flows "05+16".

**17 Missing vs unmet.** A day with nothing logged shows "No intake logged" and no percentage or shortfall. A day with unknown items shows "At least N kcal" and "Total not known, so not compared with the target". Averages state their denominator ("Mean of the 6 days with logs, out of 7") and leave empty days out. The target is the family's own number and can be switched off in Settings; the app never derives one. Tests: engine "audit 17", flows "02", "17+19", "23".

**18 Growth.** Insights > Growth: latest weight, chart, change between weigh-ins in grams and grams per day, list with delete, add sheet. Settings links there. A single weight shows no trend. Limit: **WHO curves and percentiles are deferred.** No verified reference tables were available, and approximating them would be worse than leaving them out. The screen says so.

**19 Insights.** Insights > Nutrition (7 / 30 / 90 days: averages, daily chart with gaps and hatched incomplete days, data table, calorie sources, feeding numbers) and Reactions (filters by symptom and severity, exposure history per reaction). `GET /summary/range` is new. Charts are hand-written SVG with text alternatives. Tests: engine "audit 19", flows "17+19".

**20 Dates and one hand.** Today has previous / next and a date picker; the selected day is carried into every logging screen and shown there. Main actions stick above the bottom bar. Tests: flows "08+20".

**21 Semantics and targets.** Radio groups with arrow keys, checkboxes, switch, labelled fields, `aria-live` totals, reduced-motion rules, tabular numbers, 13 px minimum for body text (12 px only for tag chips, bottom-bar labels and the summary table). Limit: no screen reader was used; roles and names were checked by script only.

**22 Reliability.** Each new entry and reaction carries a `clientId`; a repeated POST returns the stored record (unique partial index). Buttons disable while saving. A failed save keeps the form and shows the error. Unsaved meals and reactions are kept on the phone for 24 hours and offered back; a draft is never counted. Editing keeps the logged values of unchanged lines unless "Use today's values" is pressed. Tests: engine "keeps the logged values when the food is edited later, unless asked to refresh", flows "09", "22", "22b".

**23 Empty and loading.** Skeletons while loading, an empty state with a next step on every list, and a retry on every failed load. Tests: flows "23".

**24 Visit summary.** Insights > Visit summary (`pages/ReportPage.tsx`): period, section toggles, on-screen preview, CSV download, and Print. It is built in the browser; nothing is sent anywhere. Unknown values are blank cells, never 0, and text cells cannot start a spreadsheet formula. Limit: **PDF is produced through the browser's print dialog ("Save as PDF"), not as a generated file**, to avoid adding a PDF library. The print layout was checked only by emulating print media.

## Technical changes in one place

- **Engine**: `shared/src/engine.ts` (`computeEntry`) is the only place calories are computed; the form preview and the server both call it. `shared/src/summary.ts` produces day and range totals.
- **API**: `POST/PUT /entries` accept groups, feed, nursing, `clientId`, `acknowledgeUnknown`, `refreshBasis`. New `GET /summary/range` and `GET /foods/usda/:fdcId`. `GET /reactions/lookback` returns the whole range up to the onset. Foods, saved meals, reactions and settings accept the new optional fields. `GET /summary/days` is kept for old cached clients.
- **Frontend**: new pages `LogMilkPage`, `InsightsPage`, `ReportPage`; rewritten `TodayPage`, `LogMealPage`, `ReactionPage`, `FoodsPage`, `SettingsPage`; removed `LogHubPage`, `NursingPage`, `GrowthCard`.
- **No new runtime dependencies** in the app. `e2e/` has its own `package.json` (Playwright, Express) and is not part of the workspace or the Docker image.
- **No new external services.** Label photos still go to xAI only when the parent uses that feature; the wording in the app now says so.

## Deployment readiness

Not deployed. Not pushed.

- **Before deploying**: run the backend tests against MongoDB; back up the database (`mongodump` of the app's database from the mongo container); try the branch on a phone.
- **Migrations**: none to run. MongoDB builds the two `clientId` indexes on first start.
- **Configuration**: no new environment variables.
- **Steps**: merge to `main`, `git pull` on the server, `docker compose up -d --build`.
- **Rollback**: check out the previous commit and rebuild. Records written by the new version stay readable by the old one because it ignores the extra fields. Two things to know: the old version shows nursing sessions with 0 kcal, and counts unknown items as 0 again.
- **Things to look at with real data after deploying**: old nursing entries that carry a per-minute calorie estimate (they keep their stored calories and are not recalculated); any saved meal whose text says just "formula" (it will ask prepared or powder the next time it is used).

## V2 refinement (10 December 2026)

Source: `Food_Tracker_V2_UX_Refinement.pdf` and the prompt that came with it. Tested in a simulated browser against the mock server with sample data only. Not tested on a real iPhone. Nothing was pushed or deployed by this work, and no production record or setting was changed. No data model change and no migration.

| # | Change | Priority | Status | Files | Tests |
|---|---|---|---|---|---|
| A1 | Weight under the age, as of the selected day, opens Growth. "Add weight" when none, "No weight by this day" when only later ones exist. Weight card and sparkline removed. | A | Done | `pages/TodayPage.tsx` | flows 24f |
| A2 | One filter control opens a sheet (All activity, Baby feedings, Mom's meals, Reactions). Active filter shown beside Timeline with a count, "Show all" to reset, recovery action when nothing matches. Totals unaffected. | A | Done | `pages/TodayPage.tsx` | flows 24f |
| A3 | No quick-log card on Today. | A | Already done 9 Dec | | flows 24d |
| A4 | Compact header and intake card. "kcal to target" only on today; past days say "of the N kcal target". Empty categories read "Not logged". | A | Done | `pages/TodayPage.tsx` | flows, audit |
| A5 | Closed timeline rows: two-line title from the label or the stored food names (never shortened or rewritten), then time, ingredient count or feed detail, percent eaten, allergens, Estimated. | A | Done | `pages/TodayPage.tsx` | flows 24d |
| B1 | Open rows show every ingredient with amount and calories, what was consumed, the unrounded total, allergens, notes, estimate status, with Edit, Repeat, Save meal and Delete (still confirmed). | B | Done | `pages/TodayPage.tsx` | flows 24f |
| B2 | Repeat opens `/log/meal?repeat=<id>` as an unsaved draft with the same lines, foods and typed calories. Consumption is reset for the person to choose. Calories use the foods as they are now, and the draft says so. Nothing is written until Log. | B | Done for meals. Bottles and nursing have no Repeat (their Quick log shortcut already repeats the last bottle). | `pages/LogMealPage.tsx` | flows 24f |
| B3 | Multi-ingredient builder: Recent, Favourites, All foods, search, + to pick, - and + with unit steps (0.5 spoon, 5 g, 10 ml), tap the amount for unit, quick amounts and the one-time spoon weight. Last logged amount and unit are remembered from the last 14 days. One "Add N ingredients" confirm; the meal behind is untouched until then. | B | Done. External lookup stays on the Foods tab, not inside the builder. | `pages/LogMealPage.tsx`, `components/ui.tsx` | flows 13h, 24e, 27 |
| B4 | "Mixed bowl" renamed "Solid meal". Ingredient list above the add button. Empty footer says "Add ingredients to continue". | B | Done | `pages/LogMealPage.tsx`, `components/QuickLog.tsx` | flows 13h, 25 |
| B5 | "By fraction" and "By amount". Prepared amount, consumed amount, one unit for both, quick amounts, live percentage and amount not eaten. Over-prepared, negative and invalid amounts are rejected (existing engine rule). | B | Done, with one deliberate difference, below. | `pages/LogMealPage.tsx` | shared engine test, flows 03b, 25 |
| C1 | Logging forms hide the main menu and keep one sticky save bar with safe-area padding. | C | Done | `components/Layout.tsx`, `components/ui.tsx` | flows 25 |
| C2 | Quick log: six tiles, Recent with "View all saved meals", weight or length on its own row. | C | Done | `components/QuickLog.tsx` | flows 25 |
| C3 | Keyboard: the builder is a full-height sheet sized to the visible viewport with its own scrolling list and a fixed footer; amount and unit boxes share a height; decimal keyboards. | C | Done in simulation. Needs a real iPhone check. | `components/ui.tsx`, `pages/LogMealPage.tsx` | flows 27 |
| C4 | Rounding: "How calculated" and the open timeline row show the unrounded total and explain that lines are rounded only for display. 30 + 22 shown beside 53 is rounding, not a second calculation. | C | Done | `pages/LogMealPage.tsx`, `pages/TodayPage.tsx` | |
| C5 | Modilac Rice allergens. The stored food has Soy and Corn, not reviewed (read-only check of the live record). "Dairy" on the meal row was added by a word guess on the name ("formula"). Fixed: a line that is one of the foods by name uses that food's tags only. Past meals are not changed. | C | Done. Whether the product is free of milk must be confirmed against the tin. | `pages/LogMealPage.tsx` | flows 24g |
| C6 | Breakdown is by ingredient: formula mixed into a bowl counts under Formula. Now labelled on the card. | C | Done | `pages/TodayPage.tsx` | |
| D1 | Prepared batches: one preparation with a measured amount, eaten in several portions. Saving a batch counts nothing. Each portion is an ordinary entry at its own time, with the batch's ingredients as they were when it was made. The screen shows prepared, logged and remaining, a portion history, and "thrown away". More than is left cannot be logged or edited in, a repeated send is not counted twice, and removing a batch keeps its logged portions. Remaining is labelled as bookkeeping, not food safety. | D | Done in simulation. The new server routes were typechecked and mirrored in the mock server, not run against MongoDB. | `shared/src/types.ts`, `backend/src/modules/batches/*`, `backend/src/modules/entries/*`, `pages/BatchesPage.tsx`, `pages/LogMealPage.tsx`, `components/QuickLog.tsx` | flows 28 |
| D2 | Daily feeding summary in Insights: one day at a time with previous and next. Expressed milk, prepared formula, bottles, solid meals, nursing as time only, reactions as "None logged". Gaps are left as gaps. | D | Done | `pages/InsightsPage.tsx` | flows 29 |

Deliberate differences from the brief:

- Prepared amount. The brief says to use a measured final yield and not the sum of the raw ingredients. The family asked on 9 December for the ingredient total to be the default, because they do not measure the finished food. The prepared amount box is therefore filled in from the ingredients, labelled as such, and replaced by whatever is typed. A typed value smaller than the ingredients is questioned, not blocked.
- Requiring a deliberate portion choice for a new meal was considered and not done. New meals still start on "All".

Results: shared 95/95, browser flows 252/252, layout audit at 320, 375, 390 and 430 wide with 0 small targets, 0 contrast failures and 0 overflow. Backend typecheck passes. Backend API tests were not run (no MongoDB in this environment). Not measured: scroll depth and tap counts before and after. Not checked: 200% text, rotation, reduced motion beyond the existing CSS.

Screenshots: `ux-redesign/v2/` in the project files (simulated 390 x 844, sample data).

Data impact of Phase D: additive only. A new `batches` collection is created the first time a batch is saved, and portion entries carry an optional `batchId`. No existing record is read differently or rewritten, and there is no migration. Batches need a connection: they are not queued offline.

Known limits of batches: a portion is a share of the whole batch, so a batch is one mixed food (separately served items are refused). Opening a portion in the full meal editor allows its ingredients to be changed, which changes that portion only. There is no "edit batch" yet: remove and save again.

Rollback: `git revert` of the V2 commits. Entries logged from a batch remain valid ordinary entries; the unused `batches` collection can be left in place.
