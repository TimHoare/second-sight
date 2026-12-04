import argparse
import csv
import html
import json
import re
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import pandas as pd
import rdata

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "docs" / "data" / "goals.json"

UNDERSTAT_RDS_URL = "https://github.com/JaseZiv/worldfootballR_data/releases/download/understat_shots/epl_shot_data.rds"
FPL_BASE = "https://raw.githubusercontent.com/vaastav/Fantasy-Premier-League/master/data"
FPL_SEASONS = ["2016-17", "2017-18", "2018-19", "2019-20", "2020-21", "2021-22", "2022-23", "2023-24", "2024-25"]
LAST_TRUSTED_MIRROR_SEASON = 2024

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
POSITION = {1: 0, 2: 1, 3: 2, 4: 3}
POINT_DEDUCTIONS = {2023: {"Everton": 8, "Nottingham Forest": 4}}
PROMOTED_INTO_2014 = {"Leicester", "Burnley", "Queens Park Rangers"}
KNOWN_CHAMPIONS = {2014: "Chelsea", 2015: "Leicester", 2016: "Chelsea", 2017: "Man City", 2018: "Man City", 2019: "Liverpool", 2020: "Man City", 2021: "Man City", 2022: "Man City", 2023: "Man City", 2024: "Liverpool"}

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
    "Understat shot data (via the worldfootballR_data archive)",
    "Player positions from the vaastav/Fantasy-Premier-League archive",
]


def team(name):
    name = html.unescape(name)
    return TEAM_ALIASES.get(name, name)


def norm(name):
    text = unicodedata.normalize("NFKD", name)
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("ø", "o").replace("Ø", "O").replace("ß", "ss").replace("ł", "l").replace("đ", "d")
    return re.sub(r"[^a-z ]", "", text.lower().replace("-", " ")).split()


def download(url, path, refresh):
    if path.exists() and not refresh:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    print(f"downloading {url}")
    request = urllib.request.Request(url, headers={"User-Agent": "second-sight dataset builder"})
    with urllib.request.urlopen(request) as response:
        path.write_bytes(response.read())


def fetch_sources(refresh):
    download(UNDERSTAT_RDS_URL, RAW / "epl_shot_data.rds", refresh)
    download(f"{FPL_BASE}/master_team_list.csv", RAW / "fpl" / "master_team_list.csv", refresh)
    for season in FPL_SEASONS:
        download(f"{FPL_BASE}/{season}/players_raw.csv", RAW / "fpl" / f"players_raw_{season}.csv", refresh)
        if season >= "2019-20":
            download(f"{FPL_BASE}/{season}/teams.csv", RAW / "fpl" / f"teams_{season}.csv", refresh)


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


def load_fpl_teams():
    by_season = defaultdict(dict)
    with open(RAW / "fpl" / "master_team_list.csv") as f:
        for row in csv.DictReader(f):
            by_season[row["season"]][int(row["team"])] = team(row["team_name"])
    for season in FPL_SEASONS:
        path = RAW / "fpl" / f"teams_{season}.csv"
        if path.exists():
            with open(path) as f:
                for row in csv.DictReader(f):
                    by_season[season][int(row["id"])] = team(row["name"])
    return by_season


def load_fpl_players():
    fpl_teams = load_fpl_teams()
    rows = []
    for season in FPL_SEASONS:
        with open(RAW / "fpl" / f"players_raw_{season}.csv", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                rows.append(
                    {
                        "season": int(season[:4]),
                        "team": fpl_teams[season].get(int(row["team"])),
                        "full": norm(f'{row["first_name"]} {row["second_name"]}'),
                        "first": norm(row["first_name"]),
                        "second": norm(row["second_name"]),
                        "web": norm(row["web_name"]),
                        "pos": POSITION.get(int(row["element_type"]), -1),
                    }
                )
    return rows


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


def assign_positions(goals, players, teams, matches):
    fpl = load_fpl_players()
    by_season_team = defaultdict(list)
    by_season = defaultdict(list)
    for r in fpl:
        by_season_team[(r["season"], r["team"])].append(r)
        by_season[r["season"]].append(r)

    def best(cands, tokens):
        scored = sorted(((name_score(tokens, c), c["pos"]) for c in cands), reverse=True)
        if not scored or scored[0][0] < 2:
            return None
        top = scored[0][0]
        positions = {pos for s, pos in scored if s == top}
        return positions.pop() if len(positions) == 1 else None

    position_by_player_season = {}
    for g in goals:
        m = matches[g["m"]]
        season = season_of(m["date"])
        team_name = teams.names[m["home"] if g["side"] == 0 else m["away"]]
        key = (g["p"], season)
        if key in position_by_player_season:
            continue
        tokens = norm(players.names[g["p"]])
        pos = best(by_season_team.get((season, team_name), []), tokens)
        if pos is None:
            pos = best(by_season.get(season, []), tokens)
        position_by_player_season[key] = pos

    seasons_by_player = defaultdict(dict)
    for (p, season), pos in position_by_player_season.items():
        if pos is not None:
            seasons_by_player[p][season] = pos
    stats = Counter()
    for g in goals:
        season = season_of(matches[g["m"]]["date"])
        known = seasons_by_player.get(g["p"], {})
        if season in known:
            g["pos"] = known[season]
            stats["direct"] += 1
        elif known:
            nearest = min(known, key=lambda s: abs(s - season))
            g["pos"] = known[nearest]
            stats["nearest_season"] += 1
        else:
            g["pos"] = -1
            stats["unknown"] += 1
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

    goals.sort(key=lambda g: (matches[g["m"]]["date"], g["m"], g["bf"] + g["ba"]))
    current_season = season_of(max(m["date"] for m in matches))
    position_stats = assign_positions(goals, players, teams, matches)
    print(f"positions: {dict(position_stats)}")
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
                "src": ["understat"],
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
        "goals": columnar(goals, ["m", "side", "min", "per", "clock", "p", "ast", "sit", "body", "la", "xg", "x", "y", "bf", "ba", "pg", "pn", "pos", "src"]),
    }
    remap = {old: new for new, old in enumerate(keep_matches)}
    payload["goals"]["m"] = [remap[m] for m in payload["goals"]["m"]]
    payload["goals"]["clock"] = [c if c != f"{m}′" else "" for c, m in zip(payload["goals"]["clock"], payload["goals"]["min"])]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {OUT.relative_to(ROOT)}: {len(goals)} goals, {len(players.names)} players, {len(teams.names)} teams, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
