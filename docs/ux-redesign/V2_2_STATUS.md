# V2.2 Compact Nutrition: implementation status

Branch `v2-refinement`. Brief: `Food_Tracker_V2_2_Compact_Nutrition.pdf` plus the written prompt of 10 December 2026. Scope: Insights > Nutrition only. Reactions, Growth, Today, logging, export and the calculation code are unchanged.
Everything was checked in a simulated phone browser against the mock API in `e2e/` with fictional fixtures. Nothing was tested on a real iPhone or with VoiceOver.

## Page height (same seeded fixture, 7 days, default settings, normal text)

| Viewport | Before (V2.1) | After (V2.2) | Change |
| --- | --- | --- | --- |
| 390 x 844 | 2,054 px (2.43 screens) | 1,008 px (1.19 screens) | 51% shorter |
| 320 x 844 | 2,202 px (2.61 screens) | 1,113 px (1.32 screens) | 49% shorter |

Trade-offs: the daily table, the full feeding summary, the per-day source split and the long explanations are one tap away instead of on the page. Touch targets stay at 44 px.

## Results

| Check | Result |
| --- | --- |
| Shared unit tests | 109 of 109 pass |
| Frontend typecheck and build | pass |
| `e2e/flows.mjs` | 329 of 329 pass, no console errors |
| `e2e/audit.mjs` at 320, 375, 390, 430, light and dark, including the three new sheets | 0 small targets, 0 contrast failures, 0 overflow |
| 200% zoom (195 px wide layout) | no sideways scrolling; content wraps and the page scrolls |
| Backend | not changed in V2.2 |

## Acceptance criteria

| | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| A | One chart, compact KPIs, source bar, one feeding summary row; no donut, no expanded summary, no second chart, no Include today switch on the page | Done | flows 17+19 "A" |
| B | Every earlier metric selectable in the one chart; unit, legend, selected value, table and overlays follow | Done. Eight choices: daily calories stacked by source (default), total kcal, solids kcal, kcal per solid meal, solid meals, expressed milk, prepared formula, nursing time (only when minutes exist in the period). Fixtures: empty, all-unknown, zero known subtotal, single point, very large value, mixed, 90 days (weekly bars). | flows 17+19 "B", 30 |
| C | Include today moves dates, coverage, averages, breakdown, chart and table together; visible "includes today"; target only on daily calorie charts; average line uses the metric's own denominator | Done. Policy when off: a preset period is the last N completed calendar days. Local-midnight boundary tested. | flows 17+19 "C", 30 |
| D | Chart day drives the daily summary and Open day; metric switch keeps the day; a day outside a new period is replaced with a visible note; table equals chart | Done. Period, metric and selected day survive Open day and back. | flows 17+19 "D" |
| E | Feeding summary opens and closes without moving the page or touching data; Daily and Period average label their scope; all fields kept | Done. Two fields were added to the sheet that were previously elsewhere: logged calories and unknown items. Means and totals are labelled apart. | flows 17+19 "E" |
| F | 320 to 430 px, 200% zoom, keyboard, focus trap and restore, Escape, contrast | Done in simulation. Sheets use the existing `Sheet` and `useModal` (focus trap, inert background, focus restored, Escape). Real iPhone, VoiceOver and safe-area on a device: not checked. | audit, flows "F" |
| G | Measured before and after | Done, table above | flows "G" guards 1.5 screens |

## Definitions kept (no calculation changed)

- Avg. daily calories: known logged kcal divided by days with logs. Days without logs are left out. Days with unknown items count with their known subtotal and the card says "known subtotal"; otherwise "est." when typical estimates are included.
- Avg. per solid meal: solid-source kcal of solid meals whose items all have known calories, divided by that meal count. Not a mean of daily means, and not whole-meal calories (formula in the bowl is excluded). Unchanged from V2.1.
- Breakdown: ingredient-level consumed calories, one source each. No segment is drawn for a zero share. With no known calories there is a sentence instead of percentages.
- Example fixture from the brief, built in the test from 16 meals: 1,111 kcal, 278 per logged day, 64 per meal, 92% and 8%, latest day 301. Nothing is hardcoded.

## Files

`pages/insights/Nutrition.tsx` (rewritten), `pages/insights/shared.tsx` (`useStored`, `grp`), `pages/InsightsPage.tsx`, `components/insightCharts.tsx` (reference lines), `e2e/flows.mjs`, `e2e/audit.mjs`.

## Limits

- Scroll position is not restored after Open day and back; the page is about one screen, and period, metric and day are restored.
- In weekly-bar mode (46 days or more, daily calories only) the strip shows the week and has no Open day; the other metrics stay daily.
- The average line is not drawn on weekly bars.
- The visit summary keeps its own period buttons and always includes today; it uses the same calculation.
- Display preferences live in the browser (local and session storage) and change no records.

## Data and rollback

No server change, no migration. Rollback: `git revert` of the V2.2 commit.

Screenshots (fixture data, simulated 390 x 844, both themes): `ux-redesign/v2.2/` in the project files.
