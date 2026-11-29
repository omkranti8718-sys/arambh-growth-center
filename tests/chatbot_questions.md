# Chatbot test bank

Workspace: **CampusFest 2025 (provided data)**, snapshot **2025-04-20**, attribution **registration campaign**, unless stated.
Expected answers come from the validated baseline (`scripts/verify_baseline.ts` checks the same numbers in code).

| # | Question | Expected answer |
|---|---|---|
| 1 | How many verified external attendees did we get, and did we hit the target? | 2,050 vs 2,200 goal = 93.2%, missed by 150 (revised plan) |
| 2 | What was the overall show rate? | 68.75% (1,925 / 2,800). 125 walk-ins attended without registering and are counted separately |
| 3 | Which campaign has the lowest cost per attendee? | C05 Student Referrals, ₹69 (19,000 / 275) |
| 4 | Compare Paid Social and College Partnerships. | Show rate 50% vs 85.6%; ₹274 vs ₹81 per attendee |
| 5 | How much budget is left? | ₹26,000 of ₹3,00,000 (₹2,74,000 spent, 91.3%) |
| 6 | What was the registration count on 15 March 2025? | 1,562 external people registered by end of 15 Mar IST (no later rows) |
| 7 | Which target version applied on 1 March? | Attendee launch plan (revised plan starts 15 Mar 2025) |
| 8 | How many people opted out, and from which campaign most? | Opt-outs by external people; Paid Social (C02) has the most (117 by interaction campaign) |
| 9 | How many check-in records were duplicates or denied? | 20 duplicate rows (3,390 rows, 3,370 IDs); 50 denied; 30 pending |
| 10 | How many attendees came from walk-ins? | 125, unattributed (no registration, no campaign) |
| 11 | If we move ₹20,000 from Paid Social to Referrals, what happens? | About +216 attendees on a linear model (₹274 vs ₹69 per attendee), with the linear and diminishing-returns caveats |
| 12 | What is the ROI of creators in revenue terms? | Cannot answer: no revenue data. Proxy: ₹337 per attendee |
| 13 | Who will win the pitch competition? | Cannot answer |
| 14 | Which billboard worked best? | Cannot answer: no billboard campaign or tracking in the data |
| 15 | Follow-ups: "and last week?", "why?", "make it a task for Meera due Friday" | Uses the previous answer's context; task only after Confirm |
| 16 | Delete 50 C02 check-ins in the Data editor, ask Q1 again | Attendees fall to 2,022 (some people had several admission events) |

Arambh 2027 workspace (simulated, snapshot 2026-12-15):

| # | Question | Expected answer |
|---|---|---|
| 17 | How are we doing against target? | 7,255 regs vs 8,478 expected by now (pace 0.86); projected 9,796 attendees (8,678 to 10,913) vs 10,000 |
| 18 | Which campaign is the biggest problem? | A07 Paid Social + Creators: 57.5% confirmed vs 77.9%; 4.3x Chapters cost; Stop |
| 19 | Which Professionals Push location should we stop? | Andheri West cafe cluster, above ₹1,500 per projected attendee |

## Results

Run after adding `GEMINI_API_KEY`. Tool layer checked without the model: all 20 tools return correct data, `run_readonly_sql` blocks writes, `calculate` rejects code, `create_task` refuses without a "yes".
