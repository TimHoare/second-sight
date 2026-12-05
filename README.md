# Second Sight

Think of any Premier League goal from 2014/15 to 2025/26. Answer yes or no. It works out which goal you mean, usually in about 14 questions.

Inspired by [Dark Arts](https://connectxi.live/dark-arts) from Connect XI.

## How it works

It's a Bayesian "20 questions":

- Every goal starts equally likely.
- Each answer is evidence, not a filter. A wrong answer makes the real goal less likely, not impossible, so one slip doesn't lose the game.
- The next question is the one with the most expected information. That takes into account how often people get that kind of question wrong. "Was it a penalty?" is easy to answer. "Was it scored between the 31st and 45th minute?" isn't.
- It never asks for names. "Was it Salah?" or "Did they play for Arsenal?" only ever appear as its final guess. Instead it describes things: the club's region, shirt colour, league history, the scoreline, the game state when the goal went in, how it was scored, and the scorer's position and season.
- It guesses once one goal reaches 85% confidence. When it runs out of questions, it gets three final guesses.

There are about 12,300 goals (own goals not included), so any yes/no strategy needs at least log₂(12,300) ≈ 13.6 questions on average. In simulation it averages about 14.2 with perfect answers. With realistic mistakes, it solves about 95% of games within 21 questions.

## Data

`pipeline/build_dataset.py` builds `docs/data/goals.json` from:

- **Understat** shot data for 2014/15 to 2024/25, via the [worldfootballR_data](https://github.com/JaseZiv/worldfootballR_data/releases/tag/understat_shots) archive.
- **FotMob** shot data for 2025/26, via the [FPL-Core-Insights](https://github.com/olbauday/FPL-Core-Insights) dataset. Seasons are only added once they finish, by adding them to `FCI_SEASONS`.
- **[openfootball](https://github.com/openfootball/england)** results and goal lists, to check scores and place own goals.
- **Player positions** from Transfermarkt lineups, via [transfermarkt-datasets](https://github.com/dcaribou/transfermarkt-datasets). Each scorer gets the position they started in most often for their club that season, so Trossard is a winger (a forward), and Milner is a full-back in 2016/17.

For 2025/26 and later seasons:

- FotMob's shot positions are converted to the same coordinates as Understat's: `x = 100 − start_x` and `y = 100 − start_y`.
- Scores come from openfootball where it has the match, because the FotMob file has at least one wrong score.
- Own goals are left out. For 2025/26 they come from openfootball's goal lists. For later seasons they're the goals scored by a player from the other team.
- A goal with no scorer in the shot file gets one from the per-player match stats, when only one player's goal is unaccounted for. Otherwise it still counts towards the score but isn't in the game.
- Scorers are matched to their earlier Understat names, so career totals carry across.
- FotMob doesn't record the assister or the pass before the shot, so those questions are "not recorded" for newer goals.

The build replays each match in shot order to get the score before every goal, and which half it was in. It also builds league tables and stores minutes as fans know them (83′ or 90+4′). Shot positions use Understat's Opta-style coordinates: `x` runs towards the goal being attacked, and `y = 0` is the attacker's right touchline.

```bash
uv venv .venv && uv pip install --python .venv/bin/python -r pipeline/requirements.txt
.venv/bin/python pipeline/build_dataset.py            # cached downloads in data/raw
.venv/bin/python pipeline/build_dataset.py --refresh  # download everything again
```

## Run locally

```bash
cd docs && python3 -m http.server 8765
```

There's no build step. GitHub Pages serves the `docs/` folder as it is.

## Tests and simulation (Node 22+)

```bash
node sim/benchmark.mjs --sample=2000              # perfect and human-ish answers
node sim/benchmark.mjs --answerers=human --scale=2  # double the error rate
node sim/question-mix.mjs 300 3                   # which questions get asked, plus sample games
node sim/e2e.mjs http://127.0.0.1:8765/ 3         # play 3 games in headless Chrome
```
