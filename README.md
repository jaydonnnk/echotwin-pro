# EchoTwin Pro

Photograph an echoey room, hear it fixed before you spend a dollar, and see the prediction checked against a real recording.

Built for the "Build the future with the Gemini API" hackathon, January 2027.

**Status:** in development.
The public site is a landing page for now.
See [the status file](docs/plans/echotwin-pro/00-status.md) for what works today.

## How it will work

Gemini reads photos of a room and proposes its size and materials, which the user confirms.
Gemini then tries treatment layouts within a budget, and a physics simulator scores each one.
Gemini never grades its own work.

Read [the spec](docs/spec.md) for the details and [the build plan](docs/plans/echotwin-pro/build-plan.md) for the schedule.

## Run it locally

You need Node.js 24.

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

## Checks

These run on every push.

```bash
npm run lint
npm run typecheck
npm test
npm run build
```
