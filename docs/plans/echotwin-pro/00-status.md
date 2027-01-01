# Status: EchoTwin Pro

Current plan: `build-plan.md` (v2, last checked January 2, 2027).
Prompt for a new agent: `handoff-prompt.md`.
The original plan is kept in `build-plan-v1-archived.md`. Do not follow it.

**Next step:** 1b

## Steps

Tick a step only when its pass check in section 7 of the plan is met.

**Phase 1 - Foundation**

- [x] 1a (Jan 2) - Spec, public repo, tests on push, first deploy
- [ ] 1b (Jan 3) - One live Interactions API tool call
- [ ] 1c (Jan 3) - Photo upload, room reading, confirm form

**Phase 2 - Physics, sound, and proof**

- [ ] 2a (Jan 4) - Simulator
- [ ] 2b (Jan 4) - Clap analysis
- [ ] 2c (Jan 4) - 3D box view
- [ ] 2d (Jan 5) - Before/after audio
- [ ] 2e (Jan 5) - Real-room test

**Phase 3 - Gemini planning**

- [ ] 3a (Jan 6) - Catalog and layout checks
- [ ] 3b (Jan 6) - Planning loop
- [ ] 3c (Jan 7) - Sample rooms, error states, 3 outside testers

**Phase 4 - Finish**

- [ ] 4a (Jan 8) - Feature freeze at noon, review and security pass
- [ ] 4b (Jan 9) - Video and submission
- [ ] 4c (Jan 10) - Emergency buffer

## Notes for a fresh session

- Public site: https://echotwin-pro.vercel.app
- Public repo: https://github.com/jaydonnnk/echotwin-pro
- Spec: `docs/spec.md`.
- The event application is approved.
- Gemini free tier, seen live on January 2: 20 requests per day per model, for both `gemini-helium` and `gemini-3.8-flash`. It resets at midnight Pacific time.
- 1b is written (`npm run check:gemini`) but has not passed: both models returned 429 because the daily limit was already used up.
- Gemini budget: $10 in total. Live calls are limited per step, as set out in section 7 of the plan.
- The `@google/genai` SDK retries failed calls 4 times by default. Pass `maxRetries` on every call to stay within the plan's limit of 2.
- Still unknown: whether the documented Interactions API tool calls work with a real key, and which real room will be tested.
