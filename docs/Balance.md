# Balance

Rules: [[Rules]] · Decisions: [[Design notes]]

From 2,000 or more simulated rounds a test. `npm run balance` repeats it with fewer rounds in about 30 seconds, so its numbers wobble by a few percent.

## By level, 2 players

| Level | Can lay a pile on turn 1 | Turns each | Sets / runs / chords |
| --- | --- | --- | --- |
| Floaters | 51% | 5.5 | 54 / 46 / 0% |
| 1 | 52% | 5.0 | 56 / 44 / 0% |
| 2 | 47% | 5.5 | 76 / 24 / 0% |
| 3 | 51% | 5.5 | 65 / 17 / 18% |
| 4 | 50% | 5.5 | 65 / 17 / 18% |
| 5 | 60% | 4.0 | 32 / 10 / 58% |
| 6 | 53% | 5.0 | 56 / 10 / 34% |
| 6, chords on any root (dropped) | 72% | 3.0 | 17 / 4 / 79% |

## Skill goals

How often a player who aims for the goal meets it in one game, win or lose. From 600 to 2,000 games each.

| Level | Goal | Met |
| --- | --- | --- |
| 2 | 2 scale runs in 5 rounds | 81% |
| 3 | 2 chords in 5 rounds | 79% |
| 4 | Runs or chords in 6 keys | 89% |
| 5 | 5 chords in 5 rounds | 74% |
| 6 | 8 extended chords in 13 rounds | 82% |

## Also found

- All 13 keys play alike, at about 4 turns each with 3 players
- Sharps and flats are left in hand about as often as chance predicts
- Discarding at random, like a beginner, adds up to a turn each and hardly changes the goals

## The real app

`npm run balance:engine` plays the app's own rules and Normal computer players, 2 to a game. From 200 games a level.

| Level | Turns each | Sets / runs / chords | Nobody went out | Goal met without trying | Goal met when aiming for it |
| --- | --- | --- | --- | --- | --- |
| 1 | 5.0 | 60 / 40 / 0% | 1% | 95% | – |
| 2 | 5.5 | 80 / 20 / 0% | 3% | 52% | 90% |
| 3 | 5.5 | 67 / 19 / 14% | 2% | 35% | 90% |
| 4 | 5.0 | 69 / 18 / 13% | 3% | 49% | 95% |
| 5 | 3.5 | 40 / 12 / 48% | 3% | 35% | 79% |
| 6 | 5.0 | 63 / 14 / 23% | 3% | 1% | 90% |

The last column is a one-off test of 200 to 400 games, with a computer player that lays goal piles first.

### Story opponents

Points a round gained or lost against a Normal player, at the opponent's own level. 2,500 rounds each, or 450 for Nona, who was given less time to think than in the app.

| Opponent | Style | Points a round |
| --- | --- | --- |
| Pip | gentle | −2.5 ±0.2 |
| Steph | eager | −1.4 ±0.2 |
| Tria | steady | −0.6 ±0.2 |
| Keyes | normal | 0 |
| Dom | hard | +0.4 ±0.2 |
| Nona | master | +0.7 ±0.4 |

## Can it be trusted?

The model agrees closely with the real app above. Before the app had music rules, the model playing original Floaters was also compared with the original engine and its Normal computer players. Median turns each per round:

| | 2 players | 3 players | 4 players |
| --- | --- | --- | --- |
| Real engine | 5.0 | 3.3 | 2.5 |
| Model | 5.5 | 3.7 | 2.8 |

Its players always spot their piles and name chords correctly, and never swap a wild in to take a plain card. It says nothing about fun or learning.
