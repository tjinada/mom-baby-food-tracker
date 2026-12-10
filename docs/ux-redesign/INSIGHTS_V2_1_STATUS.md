# Insights V2.1: implementation status

Branch `v2-refinement`. Brief: `Food_Tracker_V2_1_Insights_Refinement.pdf` plus the written prompt of 10 December 2026.
Everything below was checked in a simulated phone browser against the mock API in `e2e/`, with fictional fixture data. Nothing was tested on a real iPhone, with VoiceOver, or against a real MongoDB.

## Results

| Check | Result |
| --- | --- |
| `pnpm --filter @mbft/shared test` | 109 of 109 pass (14 new in `summary.test.ts`) |
| Frontend and backend `tsc --noEmit`, frontend build | pass |
| `e2e/flows.mjs` | 304 of 304 pass, no console errors |
| `e2e/audit.mjs` at 320, 375, 390, 430 wide, light and dark | 0 small targets, 0 contrast failures, 0 overflow |
| Backend API tests | not run (no MongoDB here) |

## Phase 1: analytics and dates

| Requirement | Status | Where | Evidence |
| --- | --- | --- | --- |
| One aggregation path for Today, Insights, tables and the visit summary | Already existed: `summarizeDay`, `summarizeRange`, `rangeStats` in shared code, fed from stored entries and their logged snapshots. Kept and extended; no second calorie engine. | `shared/src/summary.ts` | unit tests, flows 17+19 (table equals API values) |
| History is not recalculated after a food edit | Already existed (flows 22b). Unchanged. | | flows 22b |
| "Complete" was ambiguous | Reworded everywhere in Insights and the visit summary to "known calories for all logged items" and "known subtotal". The word "complete" no longer appears on the Nutrition tab. | `pages/insights/Nutrition.tsx`, `pages/ReportPage.tsx` | flows 17 |
| Denominators for every average | Each average says "per logged day (N)"; the info button spells out total, logged days, calendar days, exact dates, gaps, whether known subtotals are included, estimates and nursing. Per-meal mean uses only solid meals with all calories known and says how many. | `Nutrition.tsx`, `rangeStats` | unit tests, flows 17, 30 |
| Missing days are gaps, recorded zero is different | Unchanged rule, now also in the trend chart (`trendValue`): no logs is a gap, a logged day without milk is 0 ml. | `summary.ts` | unit tests, flows 19, 30 |
| Include today, default off, remembered | Switch under the period. Off: a preset period is N full days ending yesterday. On: N days ending today. Dates, coverage, averages, chart, table, donut and trend all use the same days. Today stays on the Today screen and in the Daily view. Stored on the device. | `InsightsPage.tsx`, `insights/shared.tsx` | flows 17 |
| Future-dated measurement (13 Dec seen on 10 Dec) | Cause in code: the server accepted any date; only the date picker limited it. Now the form and the server both refuse a date after today on the family's calendar (the phone sends its offset; without one the server allows the latest "today" on Earth so a valid date is never refused). An existing future record is not changed or deleted: it shows "Needs review", is left out of latest values, chart and changes, and counts again once corrected or once its date arrives. The stored 13 Dec record itself was not looked at or touched. | `backend/modules/growth/growth.routes.ts`, `summary.ts` (`splitGrowth`), `insights/Growth.tsx` | unit tests, flows 18 |
| Same-day and single measurements | No rate from one point or from two on one date; no division by zero. | `periodChange` | unit tests, flows 18 |
| Milk and formula in bottles versus bowls | New per-day fields for bottle and bowl volume, from stored entries. Mixed-bowl ingredients count once under their own source. Old entries need no change: the split is derived from what is stored. | `summarizeDay`, `types.ts` | unit tests, flows 29 |
| Nursing never becomes volume or calories | Unchanged rule; nursing shows sessions and minutes only. | | unit tests, flows 29 |

## Phase 2: navigation and Nutrition

| Requirement | Status | Where | Evidence |
| --- | --- | --- | --- |
| Underline tabs with tab semantics and arrow keys | Done | `insights/shared.tsx` (`UnderlineTabs`) | flows 19 |
| Compact range dropdown: 7, 14, 30, 90 days, all time, custom dates | Done. Exact dates and "N of M days logged" always shown. All time is capped at two years and says so. | `RangeControl`, `backend/modules/summary/summary.routes.ts` | flows 19 |
| Visit summary as a header icon; "Explore and share" removed | Done. Growth and Reactions remain reachable by the tabs, the summary by the icon. | `InsightsPage.tsx` | flows 19 |
| Two summary metrics with info disclosures | Done | `Nutrition.tsx` | flows 17 |
| Stacked daily chart, gaps, known-subtotal marker, zero-based axis, optional target (off by default), selectable day with link to the timeline, matching table | Done. Selection also moves with previous and next buttons, so it works by keyboard and screen reader. Periods of 46 days or more are drawn as weekly bars (mean per logged day) and labelled as such. | `components/insightCharts.tsx`, `Nutrition.tsx` | flows 19 |
| Donut with text legend, zero handling, category switches the trend | Done | same | flows 19, 30 |
| One Feeding summary with Daily / Period average | Done. The earlier Daily summary and Feeding cards are merged. The chosen day is kept when the period changes. | `Nutrition.tsx` | flows 29 |
| One trend selector, seven metrics | Done. Points are joined only between neighbouring days. Nursing time is offered only when minutes were recorded. Table included. | `Nutrition.tsx`, `trendValue` | flows 19 |

## Phase 3: Reactions and Growth

| Requirement | Status | Where | Evidence |
| --- | --- | --- | --- |
| Filters behind one button, active count, reset | Done | `insights/Reactions.tsx` | flows 31 |
| Event count, symptom and severity counts | Done, with the note that symptom counts can exceed events | same | flows 31 |
| No records, filtered out and failed loading told apart | Done | same | flows 31 |
| Chronological list with details and the preceding exposure timeline | Done, oldest first. The exposure view is the existing component: saved window, excluded recent hours with a deliberate "include" for that view only, baby and mom sources, neutral wording. | `Reactions.tsx`, `components/ExposureTimeline.tsx` | flows 31 |
| Food or allergen exposure history across records | Deferred (optional in the brief) | | |
| Growth hero: latest weight and latest length with their own dates, Add near the top | Done | `insights/Growth.tsx` | flows 18 |
| Weight / Length chart, 7 / 30 / 90 days / all time, real dates, straight connectors, tap a point | Done | `Growth.tsx`, `LineTrend` | flows 18 |
| Period change between first and last distinct-date measurements, elapsed days, intervals on request, variability note | Done. Length in cm and cm per week. | same | flows 18 |
| Recent measurements, View all, row menu with Edit and Delete | Done. Edit is a new `PUT /api/growth/:id` that keeps the id. | `Growth.tsx`, `growth.routes.ts` | flows 18 |

## Phase 4: WHO reference charts

Deferred. No WHO data or method exists in the repository, and the official tables could not be reached from the build environment to verify them. Nothing is shown: no curves, no percentiles, no control. The Growth tab says so in one line.

## Not verified, or not done

- Real iPhone Safari, VoiceOver, 200% text size, rotation.
- The new server code (`PUT /growth/:id`, date check, `start` and `all` on `/summary/range`) was typechecked and mirrored in the mock server, not run against MongoDB.
- The visit summary still uses its own period buttons (7, 30, 90 days, today included) and labels its period; it shares the same calculation but not the Insights period control.
- Reactions always include today; "include today" applies to nutrition averages only.
- The server check uses the phone's clock offset rather than a time zone saved in Settings. There is no time zone setting in this app yet.

## Data, migration and rollback

No migration and no change to stored records. New per-day fields are computed when read. `PUT /api/growth/:id` is additive. Rollback is `git revert` of the V2.1 commit; the two keys this adds to the phone's local storage (`mbft.insights.range`, `mbft.insights.includeToday`) are harmless if left.

Screenshots (fixture data, simulated 390 x 844, both themes): `ux-redesign/v2.1/` in the project files.
