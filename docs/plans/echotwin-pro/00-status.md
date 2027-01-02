# Status: EchoTwin Pro

Current plan: `build-plan.md` (v2, last checked January 2, 2027).
Prompt for a new agent: `handoff-prompt.md`.
The original plan is kept in `build-plan-v1-archived.md`. Do not follow it.

**Next step:** the user tests 2b, 2c, 2d, and 3a, and runs the garage test for 2e.
Live Gemini testing now waits for the end of the build, in step 4a, to save the S$7 top-up.

On January 2, the user chose to build 3a, 3b, and most of 3c before the steps they need had passed.
Steps are still ticked only after their own pass check.

## Steps

Tick a step only when its pass check in section 7 of the plan is met.

**Phase 1 - Foundation**

- [x] 1a (Jan 2) - Spec, public repo, tests on push, first deploy
- [x] 1b (Jan 2) - One live Interactions API tool call
- [x] 1c (Jan 2) - Photo upload, room reading, confirm form

**Phase 2 - Physics, sound, and proof**

- [x] 2a (Jan 2) - Simulator
- [ ] 2b (Jan 4) - Clap analysis
- [ ] 2c (Jan 3) - 3D box view
- [ ] 2d (Jan 5) - Before/after audio
- [ ] 2e (Jan 5) - Real-room test

**Phase 3 - Gemini planning**

- [ ] 3a (Jan 3) - Catalog and layout checks
- [ ] 3b (Jan 4) - Planning loop
- [ ] 3c (Jan 6) - Sample rooms, error states, 3 outside testers

**Phase 4 - Finish**

- [ ] 4a (Jan 8) - Feature freeze at noon, review and security pass
- [ ] 4b (Jan 9) - Video and submission
- [ ] 4c (Jan 10) - Emergency buffer

## Notes for a fresh session

- Public site: https://echotwin-pro.vercel.app
- Public repo: https://github.com/jaydonnnk/echotwin-pro
- Spec: `docs/spec.md`.
- The event application is approved.
- 1b passed on January 2 with `gemini-helium`: two calls, 44.8 s, 513 tokens. `gemini-3.8-flash` returned 503 and is still unproven.
- `gemini-helium` uses `high` thinking by default, which is slow. Set `thinking_level` on every call.
- 1c passed on January 2: three real photos read on the public site in 23.2 s. The sizes were not checked with a tape measure.
- Room reading uses `low` thinking: 23-37 s and about $0.02 a reading. On drawn rooms the length was off by 3-29%, so users must check it. `minimal` took 20 s but misjudged the length by 21%.
- For 3b: each `gemini-helium` call took about 20 s even with `minimal` thinking, so 120 s allows only about five turns.
- 2a accepted on January 2: at most 0.46 s a run on Vercel. Eyring matches within 10% at ordinary absorption levels only, so do not claim that match for heavily treated rooms.
- "Bare brick or block" uses brick values. Bare block absorbs very differently, so split that option before testing a bare-block room.
- Gemini Free Tier allows 20 requests per day per model.
- The user topped up S$7 on January 2, and AI Studio then showed the key's project on Tier 1, under "My Billing Account".
  - The $31 credit is on another account, "Billing Account for Education". AI Studio calls that account "inactive or unsupported", so the credit does not pay for Gemini.
  - Do not move the project to that account. A project takes the tier of its billing account, and that one shows Free.
  - Nobody has checked yet whether the key on Vercel is the same one.
- Gemini budget and live-call limits are in section 7 of the plan.
- The `@google/genai` SDK retries failed calls 4 times by default. Pass `maxRetries` on every call to stay within the plan's limit of 2.
- Gemini refuses a response format with number or length limits ("too many states for serving"). Send simple shapes, and enforce limits in our own code.
- All live readings allowed before the Cloud credit is confirmed are used. Use the saved replies in `src/fixtures/`.
- The Vercel firewall rule is live and tested: 10 requests to `/api/` per 10 minutes per IP address. Testing from one place uses up the same limit.
- 2b, 2c, 2d, and the 2e test kit are built and on `main`, but not ticked. They wait for real claps, a phone, a listener, and a real room.
- 3a is built: 5 items from 2 sellers, each with a source link and a Class A fire rating. Tests cover bad layouts.
- 3b is built, and not passed. 9 planning runs are used. Ask the user before any more.
  - One live run reached the target within 120 s: 0.53 s for $2,900, in one round. It is the recorded run.
  - No live run has finished a second round yet. The first five runs met slow or overloaded models, the next three met the Free Tier limit, and the ninth, on Tier 1, got no answer: helium hung twice and flash returned 503.
  - With the newest prompt, one first round took 11 s and reached 0.62 s for $2,320.
  - `gemini-helium` did not answer a planning request in 120 s with `low` thinking, so planning uses `minimal`.
  - `gemini-3.8-flash` refuses `minimal` thinking. At `low` it answered one planning request in 7 s with three valid layouts, the best 0.78 s for $1,740. Its other tries returned 503 or hung.
  - A model that is busy, over its limit, or silent for 65 s now hands the run to the other model. Live, the handover itself worked, but flash then returned 503. Continuing a helium conversation on flash is allowed by Google's docs and not yet seen working.
  - One round uses about 3,000 tokens in and 1,300 to 3,000 out, which is about $0.02 at list prices.
  - Gemini only tied the simple rule for the sample classroom at $3,000. At $2,000 it did better: 0.73 s against 0.78 s.
- To make a new recorded run: `npm run plan:live -- 3000 <file>`, and then `npm run plan:record -- <file>`.
- 3c still needs the real test room as a second sample, a photo for the classroom, and the 3 outside testers.
- Still unknown: which real room will be tested.
