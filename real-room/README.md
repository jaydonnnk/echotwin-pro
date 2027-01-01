# Real-room tests

Each folder here is one real test: a prediction saved first, and a measurement made afterwards.
No test has been run yet.
The steps are in [the checklist](../docs/real-room-test.md).

| File | Holds | Label |
|---|---|---|
| `room.json` | Size, materials, openings, and planned blankets | Measured with a tape |
| `bare.json` | Reverb times read from claps in the bare room | Measured |
| `prediction.json` | The predicted range, its inputs, method, and simulator version | Modeled |
| `treated.json` | Reverb times read from claps with the blankets up | Measured |
| `result.json` | Both numbers side by side, and what may be claimed | Measured against modeled |

Recordings stay out of Git, because they are large and personal.
Each measurement keeps the SHA-256 fingerprint of its recording instead.

`npm run real-room -- dry-run` tries every step on made-up recordings in a temporary folder, and saves nothing here.

## How the prediction is made

1. The bare room is measured with claps.
2. The same small amount is added to the absorption of every bare surface, one amount for each band, until the simulator repeats the measurement.
   It is at most 0.05 either way, and `prediction.json` lists it.
   If that is not enough, there is no prediction, because the description of the room must be wrong.
3. The blankets are added twice, with low and with high published absorption, and without any adjustment.
   The two results are the ends of the range.

The test passes if the measured time is within 20% of the middle of that range.
500 Hz is left out of bathrooms and other small rooms, where single resonances rule that band.

## Blanket absorption

No published table lists household blankets or duvets, so the closest cloth stands in for them.
The values and links are in [`blankets.ts`](../src/real-room/blankets.ts).

| Kind | Case | 500 | 1000 | 2000 | 4000 Hz | Closest published row |
|---|---|---|---|---|---|---|
| Blanket | Low | 0.11 | 0.18 | 0.30 | 0.44 | [10 oz cotton, flat on the wall](https://www.sfu.ca/sonic-studio-webdav/cmns/Handbook/Absorption_Coefficient.html) |
| Blanket | High | 0.70 | 0.74 | 0.88 | 0.89 | [0.5 kg wool banner, 100 mm from the wall](https://www.acoustic.ua/st/web_absorption_data_eng.pdf) |
| Duvet | Low | 0.35 | 0.45 | 0.40 | 0.44 | [18 oz velour, flat on the wall](https://www.sfu.ca/sonic-studio-webdav/cmns/Handbook/Absorption_Coefficient.html) |
| Duvet | High | 0.70 | 0.85 | 0.95 | 0.85 | [25 mm cotton felt under muslin](https://www.acoustic.ua/st/web_absorption_data_eng.pdf) |

Weight and the air gap behind the cloth decide how much it absorbs.
A blanket hung by its top edge touches the wall in some places and hangs clear in others, so it lies between flat on the wall and a full air gap.

## What could still be wrong

- The simulator assumes that 30% of reflections scatter, which stands for a furnished room.
  An empty room with flat walls scatters less, and then the blankets help less.
  Each prediction also says what the middle would be at 10%, but that does not change the pass mark.
- The simulator averages over the whole room, and the claps are heard at one spot.
- Git dates come from the laptop, so push the prediction right away. GitHub then shows when it arrived.
