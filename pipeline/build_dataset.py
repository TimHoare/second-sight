import argparse
import csv
import html
import json
import re
import unicodedata
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

import pandas as pd
import rdata

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "docs" / "data" / "goals.json"

UNDERSTAT_RDS_URL = "https://github.com/JaseZiv/worldfootballR_data/releases/download/understat_shots/epl_shot_data.rds"
LAST_TRUSTED_MIRROR_SEASON = 2024
FCI_BASE = "https://raw.githubusercontent.com/olbauday/FPL-Core-Insights/main/data"
FCI_SEASONS = [2025]
OPENFOOTBALL_BASE = "https://raw.githubusercontent.com/openfootball/england/master"
TRANSFERMARKT_BASE = "https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data"
TRANSFERMARKT_FILES = ["games", "game_lineups"]

TEAM_ALIASES = {
    "Manchester City": "Man City",
    "Manchester United": "Man United",
    "Man Utd": "Man United",
    "Newcastle United": "Newcastle",
    "Wolverhampton Wanderers": "Wolves",
    "West Bromwich Albion": "West Brom",
    "Spurs": "Tottenham",
    "Nott'm Forest": "Nottingham Forest",
    "Sheffield Utd": "Sheffield United",
    "Hull City": "Hull",
    "AFC Bournemouth": "Bournemouth",
    "Brighton & Hove Albion": "Brighton",
    "Coventry City": "Coventry",
    "Ipswich Town": "Ipswich",
    "Leicester City": "Leicester",
    "Leeds United": "Leeds",
    "Luton Town": "Luton",
    "Cardiff City": "Cardiff",
    "Stoke City": "Stoke",
    "Swansea City": "Swansea",
    "Norwich City": "Norwich",
    "Huddersfield Town": "Huddersfield",
    "QPR": "Queens Park Rangers",
    "Tottenham Hotspur": "Tottenham",
    "West Ham United": "West Ham",
}

SITUATION = {"OpenPlay": 0, "FromCorner": 1, "SetPiece": 2, "DirectFreekick": 3, "Penalty": 4}
BODY = {"RightFoot": 0, "LeftFoot": 1, "Head": 2, "OtherBodyPart": 3}
LAST_ACTION = {
    "Pass": 0,
    "Cross": 1,
    "Throughball": 2,
    "TakeOn": 3,
    "Rebound": 4,
    "Aerial": 5,
    "HeadPass": 5,
    "LayOff": 5,
    "Chipped": 6,
    "Standard": 7,
}
LAST_ACTION_OTHER = 8
ROLES = ["goalkeeper", "centre-back", "full-back", "central midfielder", "attacking midfielder", "wide midfielder", "winger", "centre-forward"]
ROLE_GROUP = [0, 1, 1, 2, 2, 2, 3, 3]
TRANSFERMARKT_ROLE = {
    "Goalkeeper": 0,
    "Centre-Back": 1,
    "Left-Back": 2,
    "Right-Back": 2,
    "Defensive Midfield": 3,
    "Central Midfield": 3,
    "midfield": 3,
    "Attacking Midfield": 4,
    "Left Midfield": 5,
    "Right Midfield": 5,
    "Left Winger": 6,
    "Right Winger": 6,
    "Centre-Forward": 7,
    "Second Striker": 7,
}
TRANSFERMARKT_NAMES = {"José Holebas": "Jose Cholevas", "Sávio": "Savinho", "Yehor Yarmoliuk": "Yegor Yarmolyuk"}
FCI_SITUATION = {"assisted": 0, "regular": 0, "fast-break": 0, "corner": 1, "set-piece": 2, "throw-in-set-piece": 2, "free-kick": 3, "penalty": 4}
FCI_BODY = {"right-foot": 0, "left-foot": 1, "head": 2, "other": 3}
POINT_DEDUCTIONS = {2023: {"Everton": 8, "Nottingham Forest": 4}}
PROMOTED_INTO_2014 = {"Leicester", "Burnley", "Queens Park Rangers"}
KNOWN_CHAMPIONS = {2014: "Chelsea", 2015: "Leicester", 2016: "Chelsea", 2017: "Man City", 2018: "Man City", 2019: "Liverpool", 2020: "Man City", 2021: "Man City", 2022: "Man City", 2023: "Man City", 2024: "Liverpool", 2025: "Arsenal"}

TEAM_INFO = {
    "Arsenal": ("Arsenal", "London", "red", False),
    "Aston Villa": ("Aston Villa", "Midlands", "claret", False),
    "Bournemouth": ("AFC Bournemouth", "South coast", "red", True),
    "Brentford": ("Brentford", "London", "red", True),
    "Brighton": ("Brighton & Hove Albion", "South coast", "blue", True),
    "Burnley": ("Burnley", "North", "claret", False),
    "Cardiff": ("Cardiff City", "Wales", "blue", False),
    "Chelsea": ("Chelsea", "London", "blue", False),
    "Coventry": ("Coventry City", "Midlands", "blue", False),
    "Crystal Palace": ("Crystal Palace", "London", "red-blue", True),
    "Everton": ("Everton", "North", "blue", False),
    "Fulham": ("Fulham", "London", "white", False),
    "Huddersfield": ("Huddersfield Town", "North", "blue", True),
    "Hull": ("Hull City", "North", "amber", False),
    "Ipswich": ("Ipswich Town", "East Anglia", "blue", False),
    "Leeds": ("Leeds United", "North", "white", False),
    "Leicester": ("Leicester City", "Midlands", "blue", False),
    "Liverpool": ("Liverpool", "North", "red", False),
    "Luton": ("Luton Town", "Home Counties", "amber", False),
    "Man City": ("Manchester City", "North", "blue", False),
    "Man United": ("Manchester United", "North", "red", False),
    "Middlesbrough": ("Middlesbrough", "North", "red", False),
    "Newcastle": ("Newcastle United", "North", "black-white", True),
    "Norwich": ("Norwich City", "East Anglia", "amber", False),
    "Nottingham Forest": ("Nottingham Forest", "Midlands", "red", False),
    "Queens Park Rangers": ("Queens Park Rangers", "London", "blue", True),
    "Sheffield United": ("Sheffield United", "North", "red", True),
    "Southampton": ("Southampton", "South coast", "red", True),
    "Stoke": ("Stoke City", "Midlands", "red", True),
    "Sunderland": ("Sunderland", "North", "red", True),
    "Swansea": ("Swansea City", "Wales", "white", False),
    "Tottenham": ("Tottenham Hotspur", "London", "white", False),
    "Watford": ("Watford", "Home Counties", "amber", False),
    "West Brom": ("West Bromwich Albion", "Midlands", "blue", True),
    "West Ham": ("West Ham United", "London", "claret", False),
    "Wolves": ("Wolverhampton Wanderers", "Midlands", "amber", False),
}

SOURCES = [
    "Understat to 2024/25 (https://github.com/JaseZiv/worldfootballR_data)",
    "FotMob from 2025/26, via FPL-Core-Insights (https://github.com/olbauday/FPL-Core-Insights)",
    "openfootball (https://github.com/openfootball/england)",
    "Transfermarkt lineup positions, via transfermarkt-datasets (https://github.com/dcaribou/transfermarkt-datasets)",
]


def team(name):
    name = re.sub(r"\s+A?FC$", "", html.unescape(name).strip())
    return TEAM_ALIASES.get(name, name)


def norm(name):
    text = unicodedata.normalize("NFKD", name)
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("ø", "o").replace("ı", "i").replace("Ø", "O").replace("ß", "ss").replace("ł", "l").replace("đ", "d")
    return re.sub(r"[^a-z ]", "", text.lower().replace("-", " ")).split()


def download(url, path, refresh, optional=False):
    if path.exists() and not refresh:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    print(f"downloading {url}")
    request = urllib.request.Request(url.replace(" ", "%20"), headers={"User-Agent": "second-sight dataset builder"})
    try:
        with urllib.request.urlopen(request) as response:
            path.write_bytes(response.read())
    except urllib.error.HTTPError as error:
        if not optional or error.code != 404:
            raise
        path.write_text("")


def fetch_sources(refresh):
    download(UNDERSTAT_RDS_URL, RAW / "epl_shot_data.rds", refresh)
    for name in TRANSFERMARKT_FILES:
        download(f"{TRANSFERMARKT_BASE}/{name}.csv.gz", RAW / "transfermarkt" / f"{name}.csv.gz", refresh)
    for season in FCI_SEASONS:
        key = f"{season}-{season + 1}"
        folder = RAW / "fci" / key
        for name in ["players.csv", "teams.csv"]:
            download(f"{FCI_BASE}/{key}/{name}", folder / name, refresh)
        for gw in range(1, 39):
            for name in ["matches.csv", "shots.csv", "playermatchstats.csv"]:
                download(f"{FCI_BASE}/{key}/By Gameweek/GW{gw}/{name}", folder / f"GW{gw}" / name, refresh, optional=True)
        download(f"{OPENFOOTBALL_BASE}/{fpl_season_key(season)}/1-premierleague-full.txt", RAW / "openfootball" / f"{season}.txt", refresh, optional=True)
        download(f"{OPENFOOTBALL_BASE}/{fpl_season_key(season)}/1-premierleague.txt", RAW / "openfootball" / f"{season}-results.txt", refresh, optional=True)


def load_understat():
    cache = RAW / "epl_shot_data.pkl"
    rds = RAW / "epl_shot_data.rds"
    if cache.exists() and cache.stat().st_mtime > rds.stat().st_mtime:
        return pd.read_pickle(cache)
    df = rdata.read_rds(rds)
    df.to_pickle(cache)
    return df


def season_of(yyyymmdd):
    year, month = yyyymmdd // 10000, yyyymmdd // 100 % 100
    return year if month >= 8 else year - 1


PLAYER_ALIASES = {
    "Joseph Willock": "Joe Willock",
    "Mathis Cherki": "Rayan Cherki",
    "Abdoul Ouattara": "Dango Ouattara",
    "Edward Nketiah": "Eddie Nketiah",
    "Oli McBurnie": "Oliver McBurnie",
}
PLAYER_BY_TEAM = {
    ("Emerson", "Tottenham"): "Emerson Royal",
    ("Emerson", "West Ham"): "Emerson Palmieri",
    ("Danilo", "Nottingham Forest"): "Danilo (Forest)",
    ("Thiago", "Brentford"): "Igor Thiago",
}


def canonical_player(name, team_name, season):
    name = html.unescape(name)
    if name == "Gabriel" and team_name == "Arsenal":
        return "Gabriel Paulista" if season <= 2016 else "Gabriel Magalhães"
    name = PLAYER_BY_TEAM.get((name, team_name), name)
    return PLAYER_ALIASES.get(name, name)


def fpl_season_key(season):
    return f"{season}-{str((season + 1) % 100).zfill(2)}"


def display_clock(minute, period):
    if period == 1 and minute > 45:
        return f"45+{minute - 45}′"
    if period == 2 and minute > 90:
        return f"90+{minute - 90}′"
    return f"{minute}′"


class Registry:
    def __init__(self):
        self.names = []
        self.index = {}

    def add(self, name):
        if name not in self.index:
            self.index[name] = len(self.names)
            self.names.append(name)
        return self.index[name]


def infer_periods(shots):
    ordered = shots.sort_values("id")
    periods = {}
    running_max = -1
    split_at = None
    rows = list(ordered[["id", "minute"]].itertuples(index=False))
    for i, (shot_id, minute) in enumerate(rows):
        if split_at is None and running_max >= 45 and minute < running_max and minute >= 44:
            split_at = i
        running_max = max(running_max, minute)
    for i, (shot_id, minute) in enumerate(rows):
        if split_at is not None:
            periods[shot_id] = 1 if i < split_at else 2
        elif minute <= 44:
            periods[shot_id] = 1
        elif minute >= 50:
            periods[shot_id] = 2
        else:
            later_first_half = any(m <= 44 for _, m in rows[i + 1 :])
            periods[shot_id] = 1 if later_first_half else 0
    return periods


def build_from_understat(df, teams, players):
    df = df.copy()
    df["side"] = df["h_a"].fillna(df["home_away"])
    df["datekey"] = df["date"].str.slice(0, 10).str.replace("-", "").astype(int)
    matches = []
    goals = []
    understat_player_of_goal = []
    for match_id, shots in df.groupby("match_id", sort=False):
        first = shots.iloc[0]
        match_index = len(matches)
        home, away = teams.add(team(first.home_team)), teams.add(team(first.away_team))
        match_season = season_of(int(first.datekey))
        hg, ag = int(first.home_goals), int(first.away_goals)
        matches.append({"date": int(first.datekey), "home": home, "away": away, "hg": hg, "ag": ag, "uid": int(match_id)})
        events = shots[shots.result.isin(["Goal", "OwnGoal"])].sort_values("id")
        if events.empty:
            continue
        periods = infer_periods(shots)
        score = [0, 0]
        match_goals = []
        for ev in events.itertuples(index=False):
            side = 0 if ev.side == "h" else 1
            credited = side if ev.result == "Goal" else 1 - side
            before = list(score)
            score[credited] += 1
            if ev.result != "Goal":
                continue
            minute = int(ev.minute) + 1
            period = periods.get(ev.id, 0)
            scoring_team = teams.names[home if side == 0 else away]
            assist = players.add(canonical_player(ev.player_assisted, scoring_team, match_season)) if isinstance(ev.player_assisted, str) and ev.player_assisted else -1
            match_goals.append(
                {
                    "m": match_index,
                    "side": side,
                    "min": minute,
                    "per": period,
                    "clock": display_clock(minute, period) if period else f"{minute}′",
                    "p": players.add(canonical_player(ev.player, scoring_team, match_season)),
                    "ast": assist,
                    "sit": SITUATION.get(ev.situation, -1),
                    "body": BODY.get(ev.shotType, -1),
                    "la": LAST_ACTION.get(ev.lastAction, LAST_ACTION_OTHER) if isinstance(ev.lastAction, str) else LAST_ACTION_OTHER,
                    "xg": int(round(float(ev.xG) * 100)),
                    "x": int(round(float(ev.X) * 100)),
                    "y": int(round(float(ev.Y) * 100)),
                    "bf": before[side],
                    "ba": before[1 - side],
                    "src": 0,
                    "uplayer": int(ev.player_id),
                }
            )
        if score != [hg, ag]:
            print(f"warning: understat match {match_id} events give {score}, final {hg}-{ag}")
        finish_player_counts(match_goals)
        goals.extend(match_goals)
    return matches, goals


def finish_player_counts(match_goals):
    totals = Counter((g["p"], g["side"]) for g in match_goals)
    seen = Counter()
    for g in match_goals:
        seen[(g["p"], g["side"])] += 1
        g["pg"] = totals[(g["p"], g["side"])]
        g["pn"] = seen[(g["p"], g["side"])]


OPENFOOTBALL_MATCH = re.compile(r"^\s+(?:\d\d:\d\d\s+)?(\S.*?)\s+v\s+(\S.*?)\s+(\d+)-(\d+)(?:\s+\(\d+-\d+\))?\s*$")
OPENFOOTBALL_GOAL = re.compile(r"(\d+)(?:\+(\d+))?'(?:\((p|og)\))?")


def load_openfootball(season):
    results = {}
    for path in [RAW / "openfootball" / f"{season}-results.txt", RAW / "openfootball" / f"{season}.txt"]:
        if not path.exists():
            continue
        lines = path.read_text(encoding="utf-8").splitlines()
        i = 0
        while i < len(lines):
            m = OPENFOOTBALL_MATCH.match(lines[i])
            i += 1
            if not m:
                continue
            key = (team(m.group(1)), team(m.group(2)))
            hg, ag = int(m.group(3)), int(m.group(4))
            entry = {"hg": hg, "ag": ag, "goals": None}
            if i < len(lines) and lines[i].strip().startswith("("):
                text, depth = "", 0
                while i < len(lines):
                    text += " " + lines[i].strip()
                    depth += lines[i].count("(") - lines[i].count(")")
                    i += 1
                    if depth <= 0:
                        break
                text = text.strip()[1:-1]
                parts = text.split(";") if ";" in text else ([text, ""] if hg > 0 else ["", text])
                goals = []
                for side, part in enumerate(parts[:2]):
                    for g in OPENFOOTBALL_GOAL.finditer(part):
                        minute, added = int(g.group(1)), int(g.group(2) or 0)
                        goals.append({"side": side, "min": minute + added, "per": 1 if minute <= 45 else 2, "kind": g.group(3)})
                if sum(1 for g in goals if g["side"] == 0) == hg and sum(1 for g in goals if g["side"] == 1) == ag:
                    entry["goals"] = goals
                else:
                    print(f"warning: openfootball {season} {key} goal list does not add up to {hg}-{ag}")
            previous = results.get(key)
            if previous is None or entry["goals"] is not None:
                results[key] = entry
    return results


def read_csv(path):
    if not path.exists() or path.stat().st_size == 0:
        return []
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def fpl_display_name(row):
    first, second = row["first_name"].split(), row["second_name"].split()
    web = row["web_name"].split(".")[-1].strip()
    web_tokens = norm(web)
    if len(first) + len(second) <= 2:
        return " ".join(first + second)
    if len(web_tokens) > 1 and web_tokens[0] in norm(row["first_name"]):
        return web
    if len(web_tokens) == 1 and web_tokens[0] in norm(row["second_name"]):
        return f"{first[0]} {web}"
    if len(web_tokens) == 1 and web_tokens[0] in norm(row["first_name"]):
        return " ".join(first) if len(first) > 1 else f"{first[0]} {second[0]}"
    return " ".join(first + second) if len(first) + len(second) <= 3 else web


def fci_player_matcher(goals, players, matches, teams):
    recent = {}
    for g in goals:
        m = matches[g["m"]]
        season = season_of(m["date"])
        if season >= 2019:
            recent[g["p"]] = (season, teams.names[m["home"] if g["side"] == 0 else m["away"]])
    candidates = [(p, norm(players.names[p]), info) for p, info in recent.items()]
    chosen = {}

    def match(row, team_name):
        code = row["player_code"]
        if code in chosen:
            return chosen[code]
        cand = {
            "full": norm(f'{row["first_name"]} {row["second_name"]}'),
            "first": norm(row["first_name"]),
            "second": norm(row["second_name"]),
            "web": [t for t in norm(row["web_name"].replace(".", " ")) if len(t) > 1],
        }
        scored = []
        for p, tokens, (season, last_team) in candidates:
            score = name_score(tokens, cand)
            same_team = last_team == team_name
            if score >= 3 or (score >= 2 and same_team):
                overlap = len(set(tokens) & (set(cand["full"]) | set(cand["web"])))
                scored.append((score + (0.5 if same_team else 0), overlap, season, p))
        scored.sort(reverse=True)
        if scored and (len(scored) == 1 or scored[0][:2] > scored[1][:2]):
            chosen[code] = players.names[scored[0][3]]
            return chosen[code]
        name = fpl_display_name(row)
        chosen[code] = PLAYER_ALIASES.get(name, name)
        return chosen[code]

    return match, chosen


def fill_missing_scorers(events, scored, fpl_players, team_names, sides, stats):
    credited = Counter(e["row"]["player_id"] and str(int(float(e["row"]["player_id"]))) for e in events if e["row"] and not e["own"])
    for side in (0, 1):
        missing = [e for e in events if e["side"] == side and not e["own"] and e["row"] is not None and e["fpl"] is None]
        if not missing:
            continue
        leftover = [p for p, n in scored.items() if n > credited[p] and p in fpl_players and team_names.get(fpl_players[p]["team_code"]) == sides[side]]
        if len(leftover) == 1 and scored[leftover[0]] - credited[leftover[0]] >= len(missing):
            for e in missing:
                e["fpl"] = fpl_players[leftover[0]]
            stats["scorer filled from match stats"] += len(missing)


def build_from_fci(season, teams, players, existing_goals, existing_matches):
    folder = RAW / "fci" / f"{season}-{season + 1}"
    team_names = {r["code"]: team(r["name"]) for r in read_csv(folder / "teams.csv")}
    fpl_players = {str(int(float(r["player_id"]))): r for r in read_csv(folder / "players.csv")}
    fixtures, shots = {}, {}
    scorers = defaultdict(Counter)
    for gw in range(1, 39):
        for r in read_csv(folder / f"GW{gw}" / "playermatchstats.csv"):
            if "-prem-" in r["match_id"] and r["goals"] and float(r["goals"]) > 0:
                scorers[r["match_id"]][str(int(float(r["player_id"])))] = int(float(r["goals"]))
        for r in read_csv(folder / f"GW{gw}" / "matches.csv"):
            if "-prem-" in r["match_id"] and r["finished"] == "True":
                fixtures[r["match_id"]] = r
        for r in read_csv(folder / f"GW{gw}" / "shots.csv"):
            if "-prem-" in r["match_id"]:
                shots[(r["match_id"], int(float(r["shot_index"])))] = r
    by_match = defaultdict(list)
    for (match_id, _), r in shots.items():
        if r["outcome"] in ("goal", "ownGoal"):
            by_match[match_id].append(r)
    openfootball = load_openfootball(season)
    match_player, chosen = fci_player_matcher(existing_goals, players, existing_matches, teams)
    matches, goals = [], []
    stats = Counter()
    for match_id, fx in sorted(fixtures.items(), key=lambda kv: kv[1]["kickoff_time"]):
        home_name = team_names[str(int(float(fx["home_team"])))]
        away_name = team_names[str(int(float(fx["away_team"])))]
        hg, ag = int(float(fx["home_score"])), int(float(fx["away_score"]))
        reference = openfootball.get((home_name, away_name))
        if reference and (reference["hg"], reference["ag"]) != (hg, ag):
            print(f"warning: {season} {home_name} v {away_name}: FotMob score {hg}-{ag}, openfootball {reference['hg']}-{reference['ag']}; using openfootball")
            hg, ag = reference["hg"], reference["ag"]
            stats["score corrected"] += 1
        home, away = teams.add(home_name), teams.add(away_name)
        match_index = len(existing_matches) + len(matches)
        datekey = int(fx["kickoff_time"][:10].replace("-", ""))
        matches.append({"date": datekey, "home": home, "away": away, "hg": hg, "ag": ag})
        events = []
        for r in by_match.get(match_id, []):
            side = 0 if r["is_home"] == "True" else 1
            minute, added = int(float(r["minute"])), int(float(r["added_time"] or 0))
            row = fpl_players.get(str(int(float(r["player_id"])))) if r["player_id"] else None
            shooter_team = team_names.get(row["team_code"]) if row else None
            plays_for_opponents = shooter_team is not None and shooter_team == (home_name, away_name)[1 - side]
            events.append({"side": side, "min": minute + added, "per": 1 if minute <= 45 else 2, "own": r["outcome"] == "ownGoal", "switched": plays_for_opponents, "row": r, "fpl": row, "index": int(float(r["shot_index"]))})
        if reference and reference["goals"] is not None:
            listed = Counter((g["side"], g["min"]) for g in reference["goals"] if g["kind"] != "og")
            for e in events:
                if e["own"] and not e["switched"] and listed[(e["side"], e["min"])] > 0:
                    e["own"] = False
                    stats["own goal relabelled"] += 1
            events = [e for e in events if not e["own"]]
            for g in reference["goals"]:
                if g["kind"] == "og":
                    events.append({"side": g["side"], "min": g["min"], "per": g["per"], "own": True, "row": None, "fpl": None, "index": 0})
        else:
            for e in events:
                e["own"] = e["own"] or e["switched"]
        fill_missing_scorers(events, scorers[match_id], fpl_players, team_names, (home_name, away_name), stats)
        events.sort(key=lambda e: (e["per"], e["min"], e["index"]))
        score = [0, 0]
        match_goals = []
        for e in events:
            before = list(score)
            score[e["side"]] += 1
            if e["own"]:
                stats["own goals"] += 1
                continue
            r, row = e["row"], e["fpl"]
            scoring_team = (home_name, away_name)[e["side"]]
            if row is None:
                stats["unknown player"] += 1
                continue
            name = match_player(row, scoring_team)
            match_goals.append(
                {
                    "m": match_index,
                    "side": e["side"],
                    "min": e["min"],
                    "per": e["per"],
                    "clock": display_clock(e["min"], e["per"]),
                    "p": players.add(name),
                    "ast": -2,
                    "sit": FCI_SITUATION.get(r["situation"], -1),
                    "body": FCI_BODY.get(r["body_part"], -1),
                    "la": -1,
                    "xg": int(round(float(r["xg"]) * 100)) if r["xg"] else -1,
                    "x": int(round(100 - float(r["start_x"]))) if r["start_x"] else -1,
                    "y": int(round(100 - float(r["start_y"]))) if r["start_y"] else -1,
                    "bf": before[e["side"]],
                    "ba": before[1 - e["side"]],
                    "src": 1,
                }
            )
        if score != [hg, ag]:
            print(f"warning: {season} {home_name} v {away_name}: goals replay to {score[0]}-{score[1]}, final {hg}-{ag}")
            stats["replay mismatch"] += 1
        finish_player_counts(match_goals)
        goals.extend(match_goals)
    stats["matches"] = len(matches)
    stats["goals"] = len(goals)
    stats["openfootball matches"] = sum(1 for m in matches if (teams.names[m["home"]], teams.names[m["away"]]) in openfootball)
    return matches, goals, stats, chosen


def name_score(understat, cand):
    if not understat:
        return 0
    u = set(understat)
    if u == set(cand["full"]):
        return 4
    if u <= set(cand["full"]) or set(cand["full"]) <= u:
        return 3
    if understat[-1] in cand["second"] and (understat[0] in cand["first"] or any(t[0] == understat[0][0] for t in cand["first"])):
        return 2.5
    if cand["web"] and (cand["web"] == understat or cand["web"] == understat[-1:] or cand["web"] == understat[:1]):
        return 2
    if understat[-1] in cand["full"] and len(understat[-1]) > 3:
        return 1
    return 0


def load_transfermarkt():
    games = pd.read_csv(RAW / "transfermarkt" / "games.csv.gz", usecols=["game_id", "competition_id", "season", "date", "home_club_id", "away_club_id", "home_club_goals", "away_club_goals"])
    games = games[games.competition_id == "GB1"]
    lineups = pd.read_csv(RAW / "transfermarkt" / "game_lineups.csv.gz", usecols=["game_id", "player_id", "club_id", "player_name", "type", "position"], dtype={"position": str})
    lineups = lineups[lineups.game_id.isin(games.game_id) & lineups.position.isin(TRANSFERMARKT_ROLE.keys())]
    lineups = lineups.merge(games[["game_id", "season"]], on="game_id")
    return games, lineups


def season_roles(lineups):
    roles = {}
    for starting in (False, True):
        rows = lineups[lineups.type == "starting_lineup"] if starting else lineups
        for (player_id, season), positions in rows.groupby(["player_id", "season"]).position:
            roles[(player_id, season)] = TRANSFERMARKT_ROLE[positions.value_counts().index[0]]
    return roles


def transfermarkt_name_score(ours, theirs):
    a, b = set(ours), set(theirs)
    if a == b or "".join(ours) == "".join(theirs):
        return 4
    if a <= b or b <= a:
        return 3
    if ours[-1] == theirs[-1]:
        return 2
    if ours[-1] in b or theirs[-1] in a:
        return 1.5
    return 0


def assign_positions(goals, players, teams, matches):
    games, lineups = load_transfermarkt()
    by_day = defaultdict(list)
    for game in games.itertuples():
        by_day[int(game.date.replace("-", ""))].append(game)
    votes = defaultdict(Counter)
    for m in matches:
        for game in by_day[m["date"]]:
            if (game.home_club_goals, game.away_club_goals) == (m["hg"], m["ag"]):
                votes[m["home"]][game.home_club_id] += 1
                votes[m["away"]][game.away_club_id] += 1
    club = {t: v.most_common(1)[0][0] for t, v in votes.items()}
    game_by_key = {(int(g.date.replace("-", "")), g.home_club_id, g.away_club_id): g.game_id for g in games.itertuples()}

    def find_game(m):
        day = date(m["date"] // 10000, m["date"] // 100 % 100, m["date"] % 100)
        for shift in (0, -1, 1):
            key = (int((day + timedelta(days=shift)).strftime("%Y%m%d")), club.get(m["home"]), club.get(m["away"]))
            if key in game_by_key:
                return game_by_key[key]
        return None

    squads = defaultdict(list)
    for row in lineups.itertuples():
        squads[(row.game_id, row.club_id)].append((norm(row.player_name), row.player_id, row.position))
    roles = season_roles(lineups)
    stats = Counter()
    known = defaultdict(dict)
    for g in goals:
        m = matches[g["m"]]
        season = season_of(m["date"])
        game = find_game(m)
        name = players.names[g["p"]]
        tokens = norm(TRANSFERMARKT_NAMES.get(name, name))
        best = None
        sides = [m["home"], m["away"]] if g["side"] == 0 else [m["away"], m["home"]]
        for team_index, bonus in zip(sides, (0.5, 0)):
            for their_tokens, player_id, position in squads.get((game, club.get(team_index)), []):
                score = transfermarkt_name_score(tokens, their_tokens)
                if score >= 1.5 and (best is None or score + bonus > best[0]):
                    best = (score + bonus, player_id, position)
        if best is None:
            g["role"] = -1
            continue
        g["role"] = roles.get((best[1], season), TRANSFERMARKT_ROLE[best[2]])
        known[g["p"]][season] = g["role"]
        stats["lineup"] += 1
    for g in goals:
        if g["role"] >= 0:
            continue
        seasons = known.get(g["p"])
        if seasons:
            season = season_of(matches[g["m"]]["date"])
            g["role"] = seasons[min(seasons, key=lambda s: abs(s - season))]
            stats["nearest_season"] += 1
        else:
            stats["unknown"] += 1
    for g in goals:
        g["pos"] = ROLE_GROUP[g["role"]] if g["role"] >= 0 else -1
    stats["clubs"] = len(club)
    return stats


def league_tables(matches, teams, current_season):
    by_season = defaultdict(lambda: defaultdict(lambda: [0, 0, 0, 0]))
    for m in matches:
        season = season_of(m["date"])
        home, away = by_season[season][m["home"]], by_season[season][m["away"]]
        home[1] += m["hg"]
        home[2] += m["ag"]
        away[1] += m["ag"]
        away[2] += m["hg"]
        home[3] += 1
        away[3] += 1
        if m["hg"] > m["ag"]:
            home[0] += 3
        elif m["hg"] < m["ag"]:
            away[0] += 3
        else:
            home[0] += 1
            away[0] += 1
    tables = {}
    previous = None
    for season in sorted(by_season):
        rows = by_season[season]
        deductions = POINT_DEDUCTIONS.get(season, {})
        for name, pts in deductions.items():
            if teams.index.get(name) in rows:
                rows[teams.index[name]][0] -= pts
        order = sorted(rows, key=lambda t: (-rows[t][0], -(rows[t][1] - rows[t][2]), -rows[t][1], teams.names[t]))
        promoted = [teams.index[n] for n in PROMOTED_INTO_2014] if previous is None else [t for t in order if t not in previous]
        complete = len(order) == 20 and all(rows[t][3] == 38 for t in order)
        tables[str(season)] = {"order": order, "promoted": promoted, "complete": complete, "played": [rows[t][3] for t in order]}
        previous = set(order)
        if complete and season in KNOWN_CHAMPIONS and teams.names[order[0]] != KNOWN_CHAMPIONS[season]:
            print(f"warning: computed champions {season} = {teams.names[order[0]]}, expected {KNOWN_CHAMPIONS[season]}")
    return tables


def columnar(goals, fields):
    return {f: [g[f] for g in goals] for f in fields}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--refresh", action="store_true", help="re-download every source file")
    args = parser.parse_args()

    fetch_sources(args.refresh)
    teams, players = Registry(), Registry()

    df = load_understat()
    df = df[df.season <= LAST_TRUSTED_MIRROR_SEASON]
    matches, goals = build_from_understat(df, teams, players)
    cutoff = max(m["date"] for m in matches)
    print(f"understat archive: {len(matches)} matches, {len(goals)} goals, last match {cutoff}")

    known_players = set(players.names)
    for season in FCI_SEASONS:
        new_matches, new_goals, stats, chosen = build_from_fci(season, teams, players, goals, matches)
        matches.extend(new_matches)
        goals.extend(new_goals)
        names = Counter(chosen.values())
        print(f"fotmob {season}: {dict(stats)}; scorers matched to earlier seasons {sum(1 for n in names if n in known_players)}, new {sum(1 for n in names if n not in known_players)}")
    position_stats = assign_positions(goals, players, teams, matches)
    print(f"positions: {dict(position_stats)}")
    goals.sort(key=lambda g: (matches[g["m"]]["date"], g["m"], g["bf"] + g["ba"]))
    current_season = season_of(max(m["date"] for m in matches))
    tables = league_tables(matches, teams, current_season)

    keep_matches = sorted({g["m"] for g in goals} | {i for i, m in enumerate(matches)})
    payload = {
        "meta": {
            "built": date.today().isoformat(),
            "sources": SOURCES,
            "understatThrough": cutoff,
            "latestMatch": max(m["date"] for m in matches),
            "currentSeason": current_season,
            "goals": len(goals),
            "codes": {
                "situation": ["open play", "corner", "set piece", "direct free-kick", "penalty"],
                "body": ["right foot", "left foot", "head", "other"],
                "lastAction": ["pass", "cross", "through ball", "dribble", "rebound", "knock-down", "chipped pass", "set piece", "other"],
                "position": ["goalkeeper", "defender", "midfielder", "forward"],
                "role": ROLES,
                "src": ["understat", "fotmob"],
            },
        },
        "teams": teams.names,
        "players": players.names,
        "matches": {
            "date": [matches[i]["date"] for i in keep_matches],
            "home": [matches[i]["home"] for i in keep_matches],
            "away": [matches[i]["away"] for i in keep_matches],
            "hg": [matches[i]["hg"] for i in keep_matches],
            "ag": [matches[i]["ag"] for i in keep_matches],
        },
        "tables": tables,
        "teamInfo": [dict(zip(["fullName", "region", "kit", "stripes"], TEAM_INFO[name])) for name in teams.names],
        "goals": columnar(goals, ["m", "side", "min", "per", "clock", "p", "ast", "sit", "body", "la", "xg", "x", "y", "bf", "ba", "pg", "pn", "pos", "role", "src"]),
    }
    remap = {old: new for new, old in enumerate(keep_matches)}
    payload["goals"]["m"] = [remap[m] for m in payload["goals"]["m"]]
    payload["goals"]["clock"] = [c if c != f"{m}′" else "" for c, m in zip(payload["goals"]["clock"], payload["goals"]["min"])]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {OUT.relative_to(ROOT)}: {len(goals)} goals, {len(players.names)} players, {len(teams.names)} teams, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
