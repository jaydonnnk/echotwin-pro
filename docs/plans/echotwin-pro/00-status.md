# Status: EchoTwin Pro

Current plan: `build-plan.md` (v2, last checked January 2, 2027).
Prompt for a new agent: `handoff-prompt.md`.
The original plan is kept in `build-plan-v1-archived.md`. Do not follow it.

**Next step:** 2b, 2c, and 2d at the same time, then 2e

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
- Gemini Free Tier allows 20 requests per day per model. The current key belongs to an account with billing.
- Gemini budget and live-call limits are in section 7 of the plan.
- The `@google/genai` SDK retries failed calls 4 times by default. Pass `maxRetries` on every call to stay within the plan's limit of 2.
- Gemini refuses a response format with number or length limits ("too many states for serving"). Send simple shapes, and enforce limits in our own code.
- All live readings allowed before the Cloud credit is confirmed are used. Use the saved replies in `src/fixtures/`.
- The Vercel firewall rule is live and tested: 10 requests to `/api/` per 10 minutes per IP address. Testing from one place uses up the same limit.
- Still unknown: whether the $31 Cloud credit covers Gemini calls, and which real room will be tested.
