# EchoTwin Pro - Build Plan v2

**Goal:** submit by Saturday, January 9, 2027, one day before the January 10, 11:59 PM PT deadline.

**One-line pitch:** Photograph an echoey room, hear it fixed before you spend a dollar, and see the prediction checked against a real recording.

This replaces v1, which is kept in `build-plan-v1-archived.md`.

## 1. What we are building

The user does five things:

1. Uploads 3-6 photos of a room, or opens a sample room.
2. Confirms the room size and wall materials that Gemini proposes.
3. Sets a budget.
4. Watches Gemini try treatment layouts, fail, and improve, with a physics simulator scoring each try.
5. Presses one button to hear the same voice before and after.

**Who it helps:** teachers, small schools, and community spaces with rooms where speech is hard to follow.

**What makes it different:**

- AcousPlan already lists before/after listening, STI, and ANSI S12.60 checks, so those features alone are not new.
- Our edge is photo input, a plan that respects what is really on the walls, and a real before/after measurement.

## 2. Rules that do not bend

- **Physics is the referee.** Gemini proposes, code scores, and Gemini never grades itself.
- **No compliance claims.** Say "modeled reverb vs 0.6 s target", never "ANSI pass". A laptop cannot certify background noise.
- **No medical claims.** Talk about speech clarity, not treating ADHD or hearing loss.
- **Every number has a source.** Prices and absorption values carry a link, or they do not ship.
- **Label what is modeled, measured, or replayed.** This applies to the app and the video.
- **Gemini runs live at runtime.** A recorded run is only a labeled fallback.
- **No people in photos.** Free-tier prompts may be used to improve Google products.

## 3. What changed from v1

| v1 | v2 | Reason |
|---|---|---|
| 15 s video to 3D room | 3-6 photos to a box room the user confirms | Automatic room size is unreliable, and box rooms cover most classrooms. |
| $400 fixes a classroom | Real prices, and the app says when the budget is too small | A typical classroom needs about 418 sq ft of panels, roughly $1,700-6,300 at $4-15 per sq ft. Recheck prices when building the catalog. |
| STI 0.42 to 0.81 | Whatever the simulator returns | The v1 numbers were not physically plausible. |
| ANSI pass/fail badge | Modeled reverb vs 0.6 s target | STI is not the criterion, and we cannot certify noise. |
| Judge claps to calibrate a sample room | Clap tool only for the user's own room | A judge's clap measures the judge's office. |
| Ray tracer tested against Sabine in all cases | Tested against Eyring in evenly covered rooms only | Sabine and Eyring ignore where panels go. |
| Gemini optimizes panel positions | Gemini finds usable surfaces and picks a buildable, affordable mix | Position alone matters little at small budgets. See section 4. |
| Decision 2, runtime TTS | Cut | A budget check is `cost <= budget`, and one static voice file is enough. |
| 4 gates and 5 tools per slice | 1 spec, automatic tests, 1 final review | v1 had no feature code until January 4. |
| First deploy January 8 | First deploy January 3 | The submission guide says to test publishing early. |

## 4. Evidence behind the design

These are results from throwaway simulations run on January 2, not from the finished app.
The test room is 30 x 30 x 9 ft with a bare reverb time of about 1.2 s.

| Test (30% scattering) | Reverb time |
|---|---|
| Bare classroom | 1.20 s |
| 100 sq ft of panels, ceiling | 0.98 s |
| 100 sq ft of panels, one wall | 0.93 s |
| 100 sq ft of panels, split over two walls | 0.92 s |
| 418 sq ft of panels, ceiling | 0.69 s |
| 418 sq ft of panels, four walls | 0.52 s |

What this means:

- **Amount matters most.** Going from 100 to 418 sq ft is the big change.
- **Position matters at large coverage.** At 100 sq ft the differences are around the limit of what people notice.
- **So do not sell "magic placement".** Sell a plan that fits the real room and the real budget.
- **Speed is fine with 10,000 rays.** Tracing all four bands in one pass took 0.1-0.3 s on a laptop, and gave the same reverb times as 40,000 rays within about 1%.
- **More rays cost too much.** At 40,000 rays, a hard bathroom took 1.1 s. Vercel may be slower than a laptop, so measure it there.
- **The engine is checkable.** In two evenly covered rooms it landed within 8% of the Eyring formula.

Clap measurement also needs care.
A simple estimator read 6.3 s for a true 1.2 s at 35 dB signal-to-noise.
Cutting the recording off before the noise floor brought it back to 1.21 s.

## 5. Architecture

**Stack:** Next.js, TypeScript strict, Three.js, Web Audio, Vitest, Zod, and `@google/genai` on Node.js 22 or later.
**Host:** Vercel, with the Gemini key stored server-side.
There is no database and no login.

Vercel is chosen because the Builder Guide lists it as an accepted tool, and it keeps hosting separate from Gemini billing.
Vercel limits request bodies to 4.5 MB by default, so the browser resizes each photo before upload.
Use a longest side of 1024 px and JPEG quality 0.75.
Six test images came out at 70-225 KB each, so 6 photos should stay well under the limit.
Reject the upload with a clear message if the total is still over 4 MB.

**Time limits:** Vercel's default limit is 300 s on the Hobby plan with Fluid compute, which is on by default.
Set `export const maxDuration = 300` on `/api/plan/route.ts`, and 60 on `/api/room/route.ts`.
Streaming does not extend the limit, because streamed time counts too.
The planning loop stops itself after 120 s and returns the best valid layout so far.
Stream each attempt as it happens, so the user sees progress instead of a blank screen.

```mermaid
flowchart LR
  A["Photos"] --> B["/api/room<br/>Gemini reads room"]
  B --> C["User confirms<br/>size and materials"]
  C --> D["/api/plan<br/>Gemini agent"]
  D <--> E["Simulator<br/>shared code"]
  D --> F["Plan, cost, score"]
  F --> G["3D view and<br/>before/after audio"]
```

| Piece | Job |
|---|---|
| `src/acoustics/` | Pure TypeScript: ray tracer, reverb time, STI, impulse response, clap analysis. Runs in both server and browser. |
| `src/catalog.ts` | About 5 treatments with price, absorption by band, source link, and date checked. |
| `src/app/api/room/route.ts` | Photos in, `RoomDraft` out, validated with Zod. |
| `src/app/api/plan/route.ts` | Runs the agent loop and streams each attempt to the screen. |
| `src/components/` | Room view, confirm form, attempt list, listen button, clap tool. |

**Core types:** `RoomDraft`, `Room`, `Opening`, `Treatment`, `Placement`, `SimResult`, `PlanAttempt`.

**Simulator:**

- Box-shaped rooms only.
- Four bands (500, 1000, 2000, and 4000 Hz) traced in one pass. Each ray carries four energy values, and stops only when all four have faded.
- Default of 10,000 rays per run, with a fixed random seed so the same layout always gets the same score.
- Scattering is included, with one documented default.
- The headline number is the average of 500, 1000, and 2000 Hz.
- STI is shown as a noise-free estimate.

**Gemini use:**

- **Model:** `gemini-helium`, with `gemini-3.8-flash` as fallback.
- **API:** the Interactions API, which the Builder Guide recommends for new apps.
  - Tool calling and the `function_result` reply are documented for JavaScript. Continue a conversation with `previous_interaction_id`.
  - Do not stream Gemini's own output. Make one normal call per turn, and stream our own progress events to the browser.
  - It still needs one live test with a real key, in step 1b. If it fails, use `generateContent` function calling.
- **Room reading:** estimates size and materials, and lists doors, windows, and whiteboards that must stay clear.
- **Planning:** calls a `simulate_layout` tool up to 5 times.
- **Code checks every layout:** budget, overlaps, and blocked surfaces. An invalid layout returns an error that Gemini must fix.
- **Fair baseline:** compare with a simple rule that puts the cheapest absorption on the largest free wall. Show the result even if Gemini only ties.

**Limits and failure handling:**

- Retry 429 and 503 errors at most twice, with backoff, because failed calls still count against quota.
- Limit visitors with Vercel's built-in firewall rule, not app code. The Hobby plan includes one rate-limit rule, counted per IP address, with a window of up to 10 minutes.
- Start with 10 requests to `/api/` per 10 minutes, which is about 5 full visits, then adjust after the outside test on January 6.
- Do not use a cookie counter, because opening an incognito window resets it. Do not use an in-memory `Map`, because it is not shared between server instances.
- Set a $20 AI Studio project spend cap for January and keep auto-reload off. The cap can run about 10 minutes late, so it is a safety net and not a hard stop.
- If Gemini is unavailable, offer a recorded run labeled "Recorded run".

## 6. The real-room proof

This is the most important part of the project.

**Room:** the largest hard, echoey room you can use with permission, such as an empty garage, tiled hall, or stairwell.
A bathroom is the fallback.
In a bathroom, compare only 1000 and 2000 Hz, because small rooms behave unpredictably at lower pitches.

**Steps:**

1. Measure the room and take photos.
2. Put the phone or laptop at a marked spot, at least 1 m from the clapper, with voice processing off.
3. Record at least 4 claps, and average the results.
4. Play the dry voice clip from a speaker at a fixed volume, and record it.
5. Set the simulator to match the bare room.
6. Predict the treated result as a range, and commit it to Git **before** hanging anything.
7. Hang blankets or duvets securely, away from heat and exits, and only for the test.
8. Repeat steps 3 and 4 from the same spots.
9. Publish predicted and measured numbers side by side, even if they disagree.

**Pass mark:** the measured value is within 20% of the middle of the predicted range.
**If it misses:** show the miss, and claim only "the app predicts the direction of change".

Blanket absorption is uncertain, so use a low and high value from published curtain tables.

## 7. Phases and steps

Each step has one pass check.
Do not start a step until every step in its "Needs" column has passed.
These are quick checks, not approval gates or review rounds.

The Gemini steps (1c, 3a, 3b) and the steps they need (2a, 2c) run January 2-4, because the Google Cloud credit expires around January 5.

### Phase 1 - Foundation (January 2-3)

| Step | Day | Build | Needs | Passes when |
|---|---|---|---|---|
| **1a** | Sat, Jan 2 | One-page spec, public repo, Next.js app, tests and lint on push, first deploy | - | The public link opens in incognito, and tests run on push |
| **1b** | Sat, Jan 2 | One live Interactions API tool call with a real key | 1a | Gemini calls a dummy tool, gets the result, and answers |
| **1c** | Sat, Jan 2 | Photo upload, `/api/room`, confirm form, firewall rule | 1b | On the public site, a real photo returns a size, materials, and blocked surfaces that the user can correct |

### Phase 2 - Physics, sound, and proof (January 3-5)

| Step | Day | Build | Needs | Passes when |
|---|---|---|---|---|
| **2a** | Sun, Jan 3 | Simulator | 1a | Evenly covered rooms match Eyring within 10% at ordinary absorption levels, and one run is under 1 s on Vercel |
| **2b** | Mon, Jan 4 | Clap analysis | 1a | A known 1.2 s decay reads within 5%, and noisy recordings are refused |
| **2c** | Sun, Jan 3 | 3D box view | 1c | The confirmed room, openings, and panels appear in the right places |
| **2d** | Tue, Jan 5 | Before/after audio | 2a | The same voice plays both ways at the same volume setting, and the difference is easy to hear |
| **2e** | Tue, Jan 5 | Real-room test | 2a, 2b | The prediction is committed first, then the measured result is recorded |

### Phase 3 - Gemini planning (January 3-6)

| Step | Day | Build | Needs | Passes when |
|---|---|---|---|---|
| **3a** | Sun, Jan 3 | Treatment catalog and layout checks | 2a | Every item has a source link, and bad layouts are rejected |
| **3b** | Mon, Jan 4 | Planning loop, `/api/plan`, attempt list, simple baseline | 1b, 2c, 3a | On the public site, Gemini tries layouts live and returns a valid plan within 120 s |
| **3c** | Wed, Jan 6 | Two sample rooms, error states, recorded fallback | 2d, 2e, 3b | 3 people reach the listen button without help |

January 7 is slack for anything that slipped.

### Phase 4 - Finish (January 8-10)

| Step | Day | Build | Needs | Passes when |
|---|---|---|---|---|
| **4a** | Fri, Jan 8 | Feature freeze at noon, then review and security pass | 3c | Every check in section 8 passes |
| **4b** | Sat, Jan 9 | Fix blockers, record the video, submit | 4a | The form shows the submission |
| **4c** | Sun, Jan 10 | Emergency buffer | 4b | Every link works in incognito |

### What only you can do

| By | Task |
|---|---|
| Sat, Jan 2 | Pick the test room and take photos of it. Check that the Cloud credit pays for Gemini calls. |
| Sun, Jan 3 | Record bare-room claps. |
| Mon, Jan 4 | Record the dry voice clip in the quietest, softest room you have. |
| Tue, Jan 5 | Run the before and after test, including the voice recordings. Top up Gemini credit. |
| Wed, Jan 6 | Ask 3 people to try the app. Join the Discord unblock session if stuck. |
| Sat, Jan 9 | Record the video and submit. |

### Gemini budget

Costs are estimates until step 3b measures them: about $0.20 per full visit, and $0.40 at worst.
A full visit is one room reading and one planning run.

| Period | Paid by | Limit |
|---|---|---|
| Everything, January 2-18 | The S$7 top-up of January 2 | The top-up, with at least half kept for judging |

The $31 Google Cloud credit is on a separate education billing account that AI Studio does not accept yet, so the plan does not count on it.

| Use | Live calls allowed | Until the credit is confirmed |
|---|---|---|
| 1c | 15 room readings | 5 |
| 3b | 30 planning runs, one saved as the recorded run | 5 |
| 3c | 3 outside testers, one visit each | Same |
| 4a | The one full live test: 3 visits, on a laptop and a phone | Same |
| 4b | 2 visits for the video | Same |

- Live testing waits for the end of the build, in step 4a. Until then, make a live call only to settle something that saved replies cannot, and ask the user first.
- Automatic tests, screen work, error states, and debugging use saved Gemini replies.
- Save the reply from every live call, so it can be replayed for free.
- Log tokens for every live call, and replace these estimates after step 3b.
- Judging needs live Gemini calls. The submission guide checks runtime Gemini use and working access before human judging.

### If we run late

- **Never cut:** 2a, 2e, or a live Gemini call.
- **Cut first:** animated rays in 2c, then the in-app clap tool in 2b. Keep the clap analysis itself, because 2e needs it.
- **Then cut:** the catalog down to 3 items, then the classroom sample room.
- **Checkpoint, January 4, end of day:** if 3b is not working, ship a single Gemini proposal scored by the simulator.

**Sample rooms:**

- **Your real test room**, with the measured results.
- **A classroom**, labeled "modeled example". Use your own photo or one with an open license.

## 8. Checks before submission

**Automatic tests:**

- Evenly covered rooms match Eyring within 10% at ordinary absorption levels.
  - That means an average absorption up to 0.16 in the classroom and hall, 0.10 in a corridor, and 0.50 in the bathroom and cube.
  - Flat or long rooms with heavier absorption miss by more, such as 16.8% for the classroom at 0.30, because Eyring assumes all sound paths are about equally long.
- Four bands in one pass match four separate passes within 3%.
- Adding absorption never raises the reverb time beyond simulation noise.
- Clap analysis recovers a known 1.2 s decay within 5% at 50, 40, and 35 dB signal-to-noise.
- Clap analysis refuses to answer when the recording is too noisy.
- Layouts that are over budget, overlapping, or on a blocked surface are rejected.
- Bad Gemini output produces a clear message, not a crash.
- The planning loop stops at its time limit and returns the best valid layout so far.

**Manual checks on the live site:**

- The full flow works in incognito on a laptop and a phone.
- Gemini is called live, and a 429 error shows the labeled fallback.
- No API key appears in the repo or browser files.
- Before and after audio use the same volume setting, so the comparison is fair.
- Text and controls are readable, and nothing overlaps.

**Process:** tests and lint run on every push.
Run one `ponytail-review`, one `review-security`, and one `no-mistakes` pass on January 8.
Do not use the 4 gates, per-slice reviews, or subagent role map from v1.

## 9. Demo video, about 95 seconds

| Time | On screen |
|---|---|
| 0:00-0:10 | The app is running, with the 3D room and the decay curve moving in time with the audio. Play the real room before, then after. Captions say "Same room. Same voice." |
| 0:10-0:20 | The problem: echo makes speech hard to follow, and it is hard to know what will help before buying. |
| 0:20-0:35 | Upload photos. Gemini fills in size, materials, and surfaces to avoid. The user confirms. |
| 0:35-1:00 | Set a budget. Gemini tries a layout, the simulator scores it, and Gemini improves it. |
| 1:00-1:10 | Press listen: modeled before and after. |
| 1:10-1:28 | The proof: the prediction saved first, then the blankets, then the measured result. |
| 1:28-1:35 | The public URL and one line on how Gemini is used. |

Include captions and a visible decay curve for judges watching on mute.

## 10. Submission checklist

- [x] Event application approved (confirmed by the builder).
- [ ] Title, and pitch under 150 characters. The live form reportedly caps it at 150, while the PDF says 160. The current pitch is 124.
- [ ] Description covers the problem, who it helps, and how it works.
- [ ] Public URL works with no login, and stays live through January 18.
- [ ] Public GitHub repo with README, setup steps, and data sources.
- [ ] Video is 60-120 seconds, in English, and shows the app within 20 seconds.
- [ ] Gemini write-up is 150-300 words and lists models, libraries, and templates.
- [ ] Every link opens in an incognito window.

## 11. Open risks

| Risk | Plan |
|---|---|
| The Cloud credit does not cover Gemini calls | Check Billing > Reports on January 2. If it does not, use the smaller limits in section 7. |
| Gemini credit runs out | Follow the budget in section 7. Visitors then get the labeled recorded run. |
| The planning loop runs too long | Stop at 120 s and return the best valid layout. The Vercel limit is 300 s. |
| A visitor burns the Gemini quota | Vercel firewall rule per IP address, plus the labeled recorded run. |
| Prepaid Gemini credit runs out during judging | Calls stop at $0. Check the balance daily from January 11 to 18. |
| The Interactions API fails in practice | Found in step 1b on January 3. Switch to `generateContent`. |
| Gemini misreads the room | The user confirms every dimension and material before simulation. |
| The real-room prediction is wrong | Publish the miss and narrow the claim. |
| Gemini only ties the simple baseline | Say so. Lead with photo input, blocked surfaces, and the real test. |
| Someone hangs unsafe material in a school | Show "Use fire-rated products and check local fire rules" on every plan. |

## 12. Not building

Video scanning, odd-shaped rooms, accounts, a database, compliance reports, live voice, contractor quotes, and business features.

## Sources

- [Submission Guide](https://cdn.cerebralvalley.ai/build-the-future-with-the-gemini-api-submission-guide-e857793d34b0b7bd.pdf)
- [Builder Guide](https://cdn.cerebralvalley.ai/build-the-future-with-the-gemini-api-builder-guide-cca7e3317d3ed8be.pdf)
- [Event page](https://cerebralvalley.ai/e/gemini-new-year-hackathon)
- [AcousPlan pricing and features](https://acousplan.com/pricing)
- [Handclap measurement study](https://www.mdpi.com/2624-599X/2/2/15)
- [ANSI S12.60 overview](https://blog.ansi.org/ansi-asa-s12-60-part-1-2010-r2020-school-acoustics)
- [Absorption coefficient table](https://sengpielaudio.com/calculator-RT60Coeff.htm)
- [Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling)
- [Gemini billing and spend caps](https://ai.google.dev/gemini-api/docs/billing)
- [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration)
- [Vercel function limits](https://vercel.com/docs/functions/limitations)
- [Vercel firewall rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)
