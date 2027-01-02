# EchoTwin Pro - Spec

The schedule and the evidence behind these choices are in [the build plan](plans/echotwin-pro/build-plan.md).
If the two disagree, the build plan wins.

## Purpose

Photograph an echoey room, hear it fixed before you spend a dollar, and see the prediction checked against a real recording.
It is for teachers, small schools, and community spaces with rooms where speech is hard to follow.

## User flow

1. Upload 3-6 photos with no people in them, or open a sample room.
2. Confirm or correct the size, materials, and blocked surfaces that Gemini proposes.
3. Set a budget in US dollars.
4. Watch Gemini try layouts while the simulator scores each one.
5. Press one button to hear the same voice before and after.

## Rules

- Gemini proposes and code scores, so Gemini never grades itself.
- Nothing is simulated until the user confirms the room.
- Results say "modeled reverb vs 0.6 s target", with no compliance or medical claims.
- Every price and absorption value carries a source link.
- Every result is labeled modeled, measured, or recorded run.
- The Gemini key stays on the server.

## Data

Lengths are stored in meters, and the screen shows feet.

| Type | Holds |
|---|---|
| `RoomDraft` | Gemini's unconfirmed guess at a `Room`, how it judged the size, and the surfaces no photo showed |
| `Room` | Length, width, height, one material per surface, and a list of `Opening` |
| `Opening` | A door, window, whiteboard, or other wall item that must stay clear: name, surface, position, and size |
| `Treatment` | A catalog item: price, absorption by band, source link, and date checked |
| `Placement` | One `Treatment` on one surface: position and size |
| `SimResult` | Reverb time by band, the headline number, and a noise-free STI estimate |
| `PlanAttempt` | A list of `Placement`, its cost, Gemini's reason for trying it, and either a `SimResult` or the reasons it was rejected |
| `PlanEvent` | One step of a planning run, as the server streams it |

## Server routes

| Route | In | Out | Time limit |
|---|---|---|---|
| `POST /api/room` | Resized photos, 4 MB in total at most | `RoomDraft`, checked with Zod | 60 s |
| `POST /api/plan` | Confirmed `Room` and budget | A stream of `PlanEvent`, one JSON value on each line | 300 s, and the loop stops itself at 120 s |

## Simulator

- Box-shaped rooms only.
- Four bands (500, 1000, 2000, and 4000 Hz) traced in one pass, with 10,000 rays and a fixed seed.
- 30% of reflections scatter in a random direction, which stands for ordinary furniture and uneven walls. This is an assumption.
- Sound lost to the air is included, at 20 °C and 50% humidity. It matters in large, hard rooms.
- Scores are the average over every place a talker and a listener could be.
- Reverb time uses the ISO 3382 "T20" fit, so it can be compared with a clap recording.
- The headline number is the average of 500, 1000, and 2000 Hz.
- STI uses the same four bands, because 125, 250, and 8000 Hz are not simulated.
- Absorption values and their sources are in `src/acoustics/absorption.ts`.

## Planning

- Gemini calls one tool, `simulate_layouts`, up to 5 times, with up to 3 layouts each time.
- A layout is a list of groups, and a group is a grid of equal panels at a position Gemini chooses.
- Code refuses a layout that is over budget, overlapping, off its surface, or over an area to keep clear. Panels also cannot go on the floor, glass, curtains, or acoustic ceiling tiles.
- Code picks the best layout, not Gemini: the cheapest one that reaches 0.6 s, or else the one with the least echo.
- The simple rule is the fair comparison: the kind of panel that absorbs the most for the budget, on the largest free wall first. It is always shown, even if Gemini only ties.
- Prices, pack sizes, absorption values, and their sources are in `src/catalog.ts`. Prices leave out sales tax, installation, and some shipping.

## When things go wrong

- A layout that is over budget, overlapping, or on a blocked surface goes back to Gemini with the reason.
- If one Gemini model is busy, over its limit, or too slow, the other one continues the same run.
- If Gemini is unavailable, the app shows the simple rule's plan, says that Gemini did not make it, and offers a saved run labeled "Recorded run".
- If the budget cannot reach the target, the app says so.

## Done when

- The full flow works on the public site, in incognito, on a laptop and a phone.
- A prediction for a real room was committed before the room was measured, and both numbers are published.

## Not building

Video scanning, odd-shaped rooms, accounts, a database, compliance reports, live voice, contractor quotes, and business features.
