# Arambh Growth Center

Command center for the growth team of **Arambh 2027**, a 1-day entrepreneurship summit at IIT Bombay, Powai, Mumbai (Saturday 6 Feb 2027).
RISA Labs Growth APM assignment, **Challenge A: Attendee Growth**. Owner: Niharika (B.Tech, IIT Bombay).

- Live link: https://omkranti8718-sys.github.io/arambh-growth-center/ (first visit takes about 20 seconds while the database is set up in your browser; the AI analyst asks for a free Gemini API key)
- Strategy deck (Part 1): `docs/Arambh_2027_Strategy.pdf`

It has four parts: an analytics dashboard, campaign and task management, a threshold engine (scale / change / stop), and an AI Growth Analyst that answers from the live database through tool calls.

Two workspaces, switchable in the top bar:
1. **CampusFest 2025 (provided data)**: `data/Attendee_Dataset.xlsx` loaded unchanged (duplicates kept in raw tables). Editable, with "Reset to original data".
2. **Arambh 2027 (simulated plan)**: our own campaign, generated from seed 2027 to 15 Dec 2026 (mid campaign). Marked simulated everywhere.

## 1. Challenge and city

Mumbai, hosted at IIT Bombay. Why:
- Mumbai University: 800+ affiliated colleges, about 8.5 lakh students (Careers360).
- Maharashtra: 34,444 DPIIT-recognised startups (Inc42, Oct 2025). Mumbai: 18 unicorns (Inc42 Datalabs).
- E-Summit IIT Bombay reported 50,000+ attendees over 2 days (IIT Bombay ACR, Feb 2026), so demand for this format is proven.

North-star metric: unique, verified, external attendees who check in on event day. IIT Bombay's own students are not counted. This matches the dataset rule (admitted + verified check-ins of external people).

## 2. Targets and model

| | Base | Stretch |
|---|---|---|
| Attendees | 10,000 | 15,000 |
| Registrations | 14,100 | 20,900 |
| Acquisition budget | ₹47L (about ₹476 per attendee) | ₹66L |

Bottom-up model (base). Show rates come from CampusFest except those marked (A).

| Segment / campaign | Regs | Show rate | Attendees | Spend |
|---|---|---|---|---|
| Arambh Chapters (college teams) | 3,000 | 85% | 2,550 | ₹9L |
| Arambh Fellows (campus ambassadors) | 2,600 | 75% | 1,950 | ₹7L |
| Referrals | 1,500 | 79% | 1,185 | ₹3L |
| Startup Pitch League + Expo | 1,600 | 80% (A) | 1,280 | ₹4L |
| Working professionals (BKC, Powai, Andheri, LinkedIn) | 2,000 | 50% (A) | 1,000 | ₹12L |
| Paid social + creators (capped test) | 2,400 | 50% | 1,200 | ₹10L |
| Organic + media barter + communities | 1,000 | 70% | 700 | ₹2L |
| **Total** | **14,100** | **70%** | **about 9,865** | **₹47L** |

The Show-up Engine has a separate **₹5L reserve**, so total planned spend is ₹52L.

- **Funnel (base):** about 1.23 lakh landing sessions → 17,400 identified (14%) → 14,100 registered (81%) → about 10,000 attended (70%).
- **Capacity (A):** 10 gates x 300 scans per hour = 3,000 per hour, so 10,000 people get in within about 3.5 hours with staggered entry slots.
- **Sensitivity:** at a 60% show rate, base falls to about 8,500. Bet 4 (Show-up Engine) guards against this.
- **81% vs 80% note:** the deck used 81% identified → registered and a 68% show rate from a first pass that included 40 internal registrations. The rule-correct values are **80.0%** (2,800 / 3,500) and **68.75%** (1,925 / 2,800). The app always computes the correct values.

## 3. Prioritisation (RICE) and bets

| # | Bet | Attendees | Budget | Decision |
|---|---|---|---|---|
| 1 | Arambh Chapters | about 2,550 | ₹9L | Double down |
| 2 | Fellows + Referral engine | about 3,100 | ₹10L | Double down |
| 3 | Startup Pitch League + Expo | about 1,280 | ₹4L + prizes | Run |
| 4 | Show-up Engine (nudges, ₹99 refundable deposit, entry slots; 70% → 78%) | about 1,100 | ₹5L | Double down |
| 5 | Professionals Push (QR-tracked activations) | about 1,000 | ₹12L | Run, stop weak locations |

RICE = Reach x Impact x Confidence / Effort. The table can be edited on the Decisions page.
- **Test only:** paid social + creators, capped at ₹10L (CampusFest: ₹274 to ₹337 per attendee, 50% show rate). Scale only if its cost per attendee comes within 1.5x of Chapters.
- **Rejected:** untracked billboards and celebrity-only hype, because neither can be measured against attendance.

## 4. Experiments and thresholds (default rules, editable in the app)

| Bet | Signal | Scale | Change | Stop |
|---|---|---|---|---|
| Chapters | regs per chapter | ≥ 60 → add 25 colleges | 30 to 60 → kits, speakers | < 30 for two cycles → stop grant |
| Fellows | regs per fellow per week; verified rate | ≥ 5 → raise top-tier rewards | 2 to 5 → leaderboard | verified < 40% → remove fellow |
| Pitch League | applications by T-10 weeks | ≥ 1,500 → more expo slots | 800 to 1,500 → incubator outreach | < 800 → finals only |
| Show-up Engine | lift vs 10% holdout | ≥ 5 pts → roll out to all | 2 to 5 pts → change message | < 2 pts → move budget |
| Professionals | ₹ per projected attendee by location | < ₹800 → double | ₹800 to ₹1,500 → change creative | > ₹1,500 → stop location |
| Paid social (and other) | ₹ per attendee vs Chapters | ≤ 1.5x → scale | 1.5x to 3x → change | > 3x → stop |

For CampusFest the generic rules are cost per attendee vs College Partnerships, and show rate (≥ 75% scale, < 55% stop).

## 5. Data rules implemented

These rules live in SQL functions (`db/functions.sql`). The dashboard and the analyst both read them.

1. A snapshot date means the end of that day in IST. Timestamped rows count if they are at or before 23:59:59 +05:30. Daily marketing rows count if `activity_date` is on or before the date.
2. Targets are versioned: the latest version whose `effective_at` is on or before the snapshot is in force.
3. Rows are deduplicated on stable IDs (activity, history, event and interaction IDs).
4. A registration's status is its latest history version on or before the snapshot.
5. Attendance = distinct external people with an admitted + verified check-in.
6. Internal, staff and test people are excluded.
7. Walk-ins are unattributed.
8. Anonymous metrics are events, not people.
9. Attribution defaults to the registration campaign; first touch is available as an option.
10. Spend is net of vendor credits.

**Validated baseline** (CampusFest, snapshot 2025-04-20). `npm run verify` runs 78 checks, all passing:
- 3,625 identified people
- 2,800 registered
- 2,050 attendees: 93.2% of the 2,200 goal (1,925 registered + 125 walk-ins)
- ₹2,74,000 spent of ₹3,00,000
- ₹133.66 per attendee
- 80.0% identified → registered, 68.75% registered → attended
- Every per-campaign number in the baseline table matches exactly
- The 15 Mar and 11 Apr snapshots contain no later records

## 6. Calculations used by the app

- **Pacing** = actual / (target x expected share by now). The expected share follows CampusFest's cumulative registration curve; linear pacing is also shown.
- **Projected registrations** = current + remaining days x trailing 14-day average daily registrations, per campaign. The range is ±1 standard deviation.
- **Projected attendees** = Σ projected registrations x the expected show rate (the CampusFest benchmark for the same channel, or the campaign's own rate after the event), plus walk-ins at 6.1% of attendees (125 / 2,050) (A).
- **Cost per projected attendee (before the event)** = spend / (registrations x expected show rate).
- **Reallocation**: Δ attendees = amount / cost of the receiving campaign − amount / cost of the giving campaign. This is linear with no saturation (A), so the gain is an upper bound.
- **Show-up lift** = treated rate − holdout rate, in points. The confirm rate is used before the event and the show rate after it.

## 7. Product tour

- **Overview:** KPI tiles (target, % of target, pace), funnel, actual vs target path, projection.
- **Campaigns:** sortable KPI table with flags. Each campaign page has its trend, funnel, rule evidence, sub-units (chapters, fellows, locations, applications), tasks and change log.
- **Diagnose:** insights computed by code, each with its numbers and a "Make task" button. Also a drop-off table, a period comparison and data quality.
- **Decisions:** threshold engine, editable rules, reallocation simulator, RICE table.
- **Tasks:** board with drag and drop, plus a list view.
- **Data editor:** edit any table, add a registration / status / check-in, bulk delete for testing, audit log (who, when, before, after), reset.
- **AI Analyst:** docked panel on every page and a full page.

## 8. AI analyst design

- **Model:** Gemini (`gemini-3-flash-preview`) with function calling, called only from the server. The provider sits behind one small interface in `server/chat.ts`, so it can be swapped.
- **Grounding:** 20 tools. They cover context, funnel, campaign metrics, targets, pacing, time series, period comparison, bottlenecks, insights, flags, projection, reallocation, tasks, sub-units, data quality, read-only SQL, calculate, and the propose / create task and status drafts. The model never does arithmetic itself; `calculate` evaluates it exactly.
- **Confirm before write:** `propose_task` and `propose_campaign_status` only save a draft, which the UI shows as a card with Confirm and Edit. `create_task` refuses unless the user's latest message is a yes. Saved tasks are marked AI and keep their evidence.
- **Uncertainty:**
  - The system prompt requires "The data can't answer this because ..." for out-of-scope questions (billboards, revenue, weather, winners).
  - It flags thin evidence when n < 30 or a campaign has fewer than 7 days of data.
  - Every answer states the workspace, the snapshot date and the attribution used.
- **Safety:** `run_readonly_sql` allows one SELECT only, runs in a read-only transaction, blocks write keywords, and returns at most 200 rows.
- **Transparency:** each answer has a "How I got this" panel listing every tool call with its input and output.
- **Follow-ups:** conversation history is stored per session in `chat_messages`, so "why?", "and for referrals?" and "make that a task" work.
- **Test bank:** `tests/chatbot_questions.md`.

## 9. Setup

```bash
npm install
npm run seed      # creates the database and loads both workspaces
npm run verify    # checks CampusFest numbers against the baseline
npm run dev       # API on :8787, app on http://localhost:5173
```

Create a `.env` file:

```
GEMINI_API_KEY=your_key        # free from https://aistudio.google.com
GEMINI_MODEL=gemini-3-flash-preview
DATABASE_URL=                  # leave empty locally (embedded Postgres in .pgdata); set a Supabase URL for deploy
```

Other scripts:
- `npm run generate`: rebuilds Arambh from seed 2027 (add `--event-day` to also simulate check-ins)
- `npm run import`: reloads the xlsx

**Live version (GitHub Pages, free):** `npm run deploy:pages` builds a static version and publishes it to the `gh-pages` branch.
- In this version the whole API runs inside the browser. The same Hono app and SQL run on PGlite (Postgres in WebAssembly), saved in IndexedDB, so each visitor's edits persist in their own browser.
- The AI analyst calls Gemini from the browser with a key the visitor pastes, which is stored only in that browser.
- For a shared database instead, run the Node server (`npm start`) with `DATABASE_URL` set to a Supabase Postgres URL.

## 10. Tools used

- Claude Code (Anthropic) wrote and tested the code from the planning handoff. Every number was then checked against the provided baseline by `scripts/verify_baseline.ts`.
- React, Vite, Tailwind, Recharts (frontend)
- Hono (API)
- PGlite (embedded Postgres, locally) or Supabase Postgres (free plan)
- Google AI Studio (Gemini, free tier)
- Render (free plan) for hosting
- Nothing was reused from templates. The generator, SQL and UI are written for this project.

## 11. Known limitations

- Arambh 2027 data is simulated. Its stories were planted on purpose so the analytics have something to find.
- Reallocation is linear and ignores diminishing returns.
- Attribution is single-touch (registration or first touch). Walk-ins and offline media cannot be attributed; offline media relies on QR codes.
- Benchmarks for the Pitch League and Professionals Push show rates are assumptions until we have our own data.
- The Gemini free tier has rate limits, and model answers can vary. Numbers stay correct because they come from tools.
- Auth is not included, so anyone with the link can edit. Reset restores the data.
# arambh-growth-center
# arambh-growth-center
