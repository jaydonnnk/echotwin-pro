# Real-room test checklist

Allow about 90 minutes, in daylight hours, because claps are loud.
Do the steps in order.
The one rule that matters: **commit and push the prediction before any blanket goes up.**

## 1. Before you go (15 min)

- [ ] Choose the largest empty, hard room you may use: a garage, a tiled hall, or a bare room.
  - A shared stairwell is an escape route, so use one only with permission, and never narrow it.
  - A living room with a sofa and curtains is a poor choice, because it is already soft.
  - **Bathroom:** the last resort. Only 1000 and 2000 Hz may be compared.
  - **Bare concrete block:** avoid it. It can absorb 4 to 10 times more than brick, and the app's "Bare brick or block" option uses brick values. Painted block is fine.
- [ ] Pack a tape measure, masking tape, a stool, the laptop, the phone with a hotspot, all your blankets and duvets, and something to hang them on.
- [ ] On an iPhone, set Settings > Apps > Voice Memos > Audio Quality to **Lossless**.
- [ ] Start a test recording, open Control Center, tap the Voice Memos controls, and choose **Standard**, not Voice Isolation ([Apple's steps](https://support.apple.com/101993), iOS 26 or later). Leave "Enhance Recording" off.
- [ ] On the laptop, run `npm run real-room -- new real-room/garage`. Use any short name, with no address, because the repository is public.

## 2. Measure the room (15 min)

- [ ] **Leave the blankets and bags outside the room.** They soak up sound even in a pile.
- [ ] Pick a front wall and face it. Right, back, and left follow clockwise.
- [ ] Measure the width (front wall), the length (front to back), and the height.
- [ ] Measure every door, window, and open doorway. "Left" is the distance from the wall's left corner as you face that wall, and "bottom" is the height above the floor.
- [ ] Measure each blanket, and decide where it will hang.
  - Use two walls that meet in a corner, not two that face each other.
  - Put nothing over a door.
- [ ] Fill in `room.json`, using the table below.
- [ ] Take photos of the empty room, with no people in them.

## 3. Record the bare room (10 min)

- [ ] Put the phone on the stool, at least 1 m from every wall. Mark its place with tape.
- [ ] Mark your own place with tape, at least 1 m from the phone. 2 m is better.
- [ ] Close the doors and windows. Turn off fans. Only you stay in the room.
- [ ] Record one memo. Wait 3 seconds, then give 6 single, hard claps with cupped hands, which makes a deeper sound. After each clap, wait for silence and then 3 seconds more. Stand still.
- [ ] Put the laptop on a marked spot, and play the dry voice clip. Write down the volume number. Record it as a second memo.
- [ ] Send the clap memo to `recordings/bare/` and the voice memo to `recordings/voice/`.
- [ ] Run `npm run real-room -- measure real-room/garage bare`. If it refuses the claps, record them again now.

## 4. Predict, commit, push (5 min)

- [ ] Run `npm run real-room -- predict real-room/garage`.
- [ ] If it warns that the change is too small, plan for more blankets and run it again.
- [ ] Copy the three Git commands it prints: add, commit, push.
- [ ] Run `npm run real-room -- status real-room/garage`. **Hang nothing until it says OK TO HANG THE BLANKETS.**

## 5. Hang the blankets (20 min)

- [ ] Hang them exactly as planned. If a size or place has to change, take them all down, and repeat step 4 first.
- [ ] Fix the top edge, and let the rest hang flat within 10 cm of the wall. A clothes rack or chair backs against the wall are safest.
- [ ] Tug each one. Nothing may fall, touch a heater, lamp, or socket, or block an exit or a stair.
- [ ] Take a photo.

## 6. Record again (10 min)

- [ ] Use the same tape marks, the same closed doors, the same person, and the same laptop volume.
- [ ] Record 6 claps, and then the voice clip, the same way as before.
- [ ] Send the clap memo to `recordings/treated/` and the voice memo to `recordings/voice/`.
- [ ] Run `npm run real-room -- measure real-room/garage treated`. If it refuses the claps, record them again before you take anything down.

## 7. Compare and clean up (10 min)

- [ ] Run `npm run real-room -- compare real-room/garage`.
- [ ] Commit and push the result, **pass or miss**.
- [ ] Take the blankets and the tape down.

If it misses, show the miss, and claim only what the command says you may claim.

## Filling in `room.json`

| Field | What to write |
|---|---|
| `name` | Such as "Empty garage". No address and no names. |
| `madeUp` | Leave it as `false`. |
| `units` | `"m"` or `"ft"`, the same for every length in the file |
| `bathroom` | `true` or `false` |
| `surfaces` | `drywall`, `plaster`, `brick`, `painted-brick` (also painted block), `concrete`, `tile`, `glass`, `wood-panel`, `wood-floor`, `vinyl`, `carpet`, `acoustic-tile`, or `curtain` |
| `openings` | One entry for each: `door`, `window`, `whiteboard`, or `other`. Copy the block for more, or use `[]` for none. |
| `blankets` | One entry for each. `kind` is `blanket` for one layer, and `duvet` for a duvet, a quilt, or a blanket folded double. Give the size as hung. |

Stuck at any point? Run `npm run real-room -- status real-room/garage`, and it names the next step.
