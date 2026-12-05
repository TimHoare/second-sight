export const ANSWERS = ["Yes", "Probably", "Don’t know", "Probably not", "No"];
export const YES = 0;
export const PROBABLY = 1;
export const DONT_KNOW = 2;
export const PROBABLY_NOT = 3;
export const NO = 4;

const NOISE = {
  strict: { yes: [0.9, 0.06, 0.025, 0.01, 0.005], no: [0.005, 0.01, 0.025, 0.06, 0.9] },
  fuzzy: { yes: [0.7, 0.16, 0.07, 0.05, 0.02], no: [0.02, 0.05, 0.07, 0.16, 0.7] },
  hazy: { yes: [0.55, 0.18, 0.15, 0.08, 0.04], no: [0.04, 0.08, 0.15, 0.18, 0.55] },
};

const BIG_SIX = new Set(["Arsenal", "Chelsea", "Liverpool", "Man City", "Man United", "Tottenham"]);
export const NAME_FAMILIES = ["player", "assist", "match", "team", "opp", "final"];
const DERBIES = [
  ["Man City", "Man United"],
  ["Liverpool", "Everton"],
  ["Arsenal", "Tottenham"],
  ["Newcastle", "Sunderland"],
];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const POSITIONS = ["goalkeeper", "defender", "midfielder", "forward"];
const POSITION_NOTES = ["", "", " (Wingers count as forwards.)", " (Wingers count as forwards.)"];
const ROLE = { centreBack: 1, winger: 6, centreForward: 7 };
const UNKNOWN = 2;

export const seasonLabel = (s) => `${s}/${String((s + 1) % 100).padStart(2, "0")}`;
const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
const entropy = (dist) => {
  let h = 0;
  for (const p of dist) if (p > 0) h -= p * Math.log2(p);
  return h;
};

function closedDoors(date) {
  if (date >= 20201202 && date <= 20201231) return null;
  return (date >= 20200617 && date <= 20200726) || (date >= 20200912 && date <= 20201201) || (date >= 20210101 && date <= 20210516);
}

export function decode(raw) {
  const g = raw.goals;
  const m = raw.matches;
  const n = g.m.length;
  const tables = raw.tables;
  const finish = new Map();
  for (const [season, table] of Object.entries(tables)) {
    table.order.forEach((teamIdx, pos) => finish.set(`${season}:${teamIdx}`, { pos: pos + 1, size: table.order.length, complete: table.complete }));
  }
  const promotedBySeason = new Map(Object.entries(tables).map(([s, t]) => [Number(s), new Set(t.promoted)]));
  const goals = [];
  for (let i = 0; i < n; i += 1) {
    const mi = g.m[i];
    const date = m.date[mi];
    const year = Math.floor(date / 1e4);
    const month = Math.floor(date / 100) % 100;
    const day = date % 100;
    const season = month >= 8 ? year : year - 1;
    const side = g.side[i];
    const home = m.home[mi];
    const away = m.away[mi];
    const team = side === 0 ? home : away;
    const opponent = side === 0 ? away : home;
    const finalFor = side === 0 ? m.hg[mi] : m.ag[mi];
    const finalAgainst = side === 0 ? m.ag[mi] : m.hg[mi];
    goals.push({
      index: i,
      match: mi,
      date,
      year,
      month,
      day,
      season,
      weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
      home,
      away,
      homeGoals: m.hg[mi],
      awayGoals: m.ag[mi],
      side,
      team,
      opponent,
      finalFor,
      finalAgainst,
      minute: g.min[i],
      period: g.per[i],
      clock: g.clock[i] || `${g.min[i]}′`,
      player: g.p[i],
      assist: g.ast[i],
      situation: g.sit[i],
      body: g.body[i],
      lastAction: g.la[i],
      xg: g.xg[i],
      x: g.x[i],
      y: g.y[i],
      scoreFor: g.bf[i],
      scoreAgainst: g.ba[i],
      playerGoalsInMatch: g.pg[i],
      playerGoalNumber: g.pn[i],
      position: g.pos[i],
      role: g.role?.[i] ?? -1,
      source: g.src[i],
      teamFinish: finish.get(`${season}:${team}`),
      oppFinish: finish.get(`${season}:${opponent}`),
      teamPromoted: promotedBySeason.get(season)?.has(team) ?? false,
      oppPromoted: promotedBySeason.get(season)?.has(opponent) ?? false,
    });
  }
  const seasonGoals = new Map();
  const careerGoals = new Map();
  for (const goal of goals) {
    const key = `${goal.season}:${goal.player}`;
    seasonGoals.set(key, (seasonGoals.get(key) ?? 0) + 1);
    careerGoals.set(goal.player, (careerGoals.get(goal.player) ?? 0) + 1);
  }
  const bootBySeason = new Map();
  for (const [key, count] of seasonGoals) {
    const season = Number(key.split(":")[0]);
    bootBySeason.set(season, Math.max(bootBySeason.get(season) ?? 0, count));
  }
  for (const goal of goals) {
    goal.playerSeasonGoals = seasonGoals.get(`${goal.season}:${goal.player}`);
    goal.playerCareerGoals = careerGoals.get(goal.player);
    goal.seasonComplete = Boolean(tables[goal.season]?.complete);
    goal.goldenBoot = goal.playerSeasonGoals === bootBySeason.get(goal.season);
  }
  return { teams: raw.teams, players: raw.players, meta: raw.meta, goals, teamInfo: raw.teamInfo, clubHistory: clubHistory(raw) };
}

function clubHistory(raw) {
  const seasons = Object.values(raw.tables);
  const complete = seasons.filter((t) => t.complete);
  return raw.teams.map((_, team) => ({
    champions: complete.some((t) => t.order[0] === team),
    relegated: complete.some((t) => t.order.indexOf(team) >= t.order.length - 3),
    everPresent: seasons.every((t) => t.order.includes(team)),
  }));
}

function coverageSpan(data) {
  const seasons = data.goals.map((g) => g.season);
  const first = Math.min(...seasons);
  const last = Math.max(...seasons);
  const finished = data.goals.some((g) => g.season === last && g.seasonComplete);
  return finished ? `between ${seasonLabel(first)} and ${seasonLabel(last)}` : `since ${seasonLabel(first)}`;
}

function clubQuestions(data, q, side) {
  const pick = side === "team" ? (g) => g.team : (g) => g.opponent;
  const info = (g) => data.teamInfo[pick(g)];
  const history = (g) => data.clubHistory[pick(g)];
  const who = side === "team" ? "the scorer’s team" : "the opponents";
  const Who = side === "team" ? "Was the scorer playing for" : "Were the opponents";
  const are = side === "team" ? "Are the scorer’s team" : "Are the opponents";
  const prefix = side === "team" ? "club" : "opp-club";
  const span = coverageSpan(data);
  const group = side === "team" ? "team" : "opponent";
  const grammar = (s) => (side === "team" ? s : s.replace("Was the scorer playing for a", "Were the opponents a"));
  q(`${prefix}:big6`, group, "strict", side === "team" ? "Was the scorer playing for one of the “Big Six” (Arsenal, Chelsea, Liverpool, Man City, Man United or Tottenham)?" : "Were the opponents one of the “Big Six”?", (g) => BIG_SIX.has(data.teams[pick(g)]));
  q(`${prefix}:london`, group, "strict", grammar(`${Who} a London club?`), (g) => info(g).region === "London");
  q(`${prefix}:north`, group, "strict", grammar(`${Who} a club from the North of England?`), (g) => info(g).region === "North");
  q(`${prefix}:midlands`, group, "strict", grammar(`${Who} a club from the Midlands?`), (g) => info(g).region === "Midlands");
  q(`${prefix}:south-coast`, group, "strict", grammar(`${Who} a south-coast club (Bournemouth, Brighton or Southampton)?`), (g) => info(g).region === "South coast");
  q(`${prefix}:wales`, group, "strict", grammar(`${Who} a Welsh club?`), (g) => info(g).region === "Wales");
  q(`${prefix}:red`, group, "fuzzy", `Do ${who} play in red shirts (red stripes count)?`, (g) => info(g).kit === "red");
  q(`${prefix}:blue`, group, "fuzzy", `Do ${who} play in blue shirts (blue stripes count)?`, (g) => info(g).kit === "blue");
  q(`${prefix}:claret`, group, "fuzzy", `Do ${who} play in claret and blue?`, (g) => info(g).kit === "claret");
  q(`${prefix}:white`, group, "fuzzy", `Do ${who} play in white shirts?`, (g) => info(g).kit === "white");
  q(`${prefix}:amber`, group, "fuzzy", `Do ${who} play in yellow, gold, amber or orange?`, (g) => info(g).kit === "amber");
  q(`${prefix}:stripes`, group, "fuzzy", `Do ${who} play in striped or hooped shirts?`, (g) => info(g).stripes);
  q(`${prefix}:united`, group, "strict", `Does the full name of ${who} include “United”?`, (g) => info(g).fullName.includes("United"));
  q(`${prefix}:city`, group, "strict", `Does the full name of ${who} include “City”?`, (g) => info(g).fullName.includes("City"));
  q(`${prefix}:town-albion`, group, "fuzzy", `Does the full name of ${who} include “Town”, “Albion” or “Wanderers”?`, (g) => /Town|Albion|Wanderers/.test(info(g).fullName));
  q(`${prefix}:won-league`, group, "strict", `Have ${who} won the Premier League at any point ${span}?`, (g) => history(g).champions);
  q(`${prefix}:ever-present`, group, "fuzzy", `Have ${who} been in the Premier League every season ${span}?`, (g) => history(g).everPresent);
  q(`${prefix}:ever-relegated`, group, "fuzzy", `${are} a club that has been relegated from the Premier League ${span}?`, (g) => history(g).relegated);
}

const outsideBox = (g) => g.x < 83 || g.y < 21 || g.y > 79;
const sixYardBox = (g) => g.x >= 94 && g.y >= 37 && g.y <= 63;
const knownState = (g) => g.scoreFor >= 0 && g.scoreAgainst >= 0;
const knownFinal = (g) => g.finalFor >= 0 && g.finalAgainst >= 0;
const won = (g) => g.finalFor > g.finalAgainst;
const winningGoal = (g) => won(g) && g.scoreFor === g.finalAgainst;
const when = (ok, value) => (ok ? value : null);

function buildQuestions(data) {
  const teamName = (t) => data.teams[t] ?? "";
  const list = [];
  const q = (id, group, noise, text, test) => list.push({ id, group, noise, text, test });
  const span = coverageSpan(data);

  q("home", "match", "strict", "Was the scorer’s team playing at home?", (g) => g.side === 0);
  clubQuestions(data, q, "team");
  clubQuestions(data, q, "opponent");
  const region = (t) => data.teamInfo[t].region;
  q("london-derby", "match", "strict", "Was it a London derby (both teams from London)?", (g) => region(g.team) === "London" && region(g.opponent) === "London");
  q("same-region", "match", "fuzzy", "Were both clubs from the same part of the country (both northern, both London, both Midlands…)?", (g) => region(g.team) === region(g.opponent));
  q("derby", "match", "strict", "Was it a Manchester, Merseyside, North London or Tyne–Wear derby?", (g) => DERBIES.some(([a, b]) => [teamName(g.team), teamName(g.opponent)].sort().join() === [a, b].sort().join()));
  q("won", "result", "strict", "Did the scorer’s team win the match?", (g) => when(knownFinal(g), won(g)));
  q("drew", "result", "strict", "Did the match end in a draw?", (g) => when(knownFinal(g), g.finalFor === g.finalAgainst));
  q("goals4", "result", "fuzzy", "Were there four or more goals in the match?", (g) => when(knownFinal(g), g.finalFor + g.finalAgainst >= 4));
  q("goals6", "result", "strict", "Were there six or more goals in the match?", (g) => when(knownFinal(g), g.finalFor + g.finalAgainst >= 6));
  q("cleansheet", "result", "strict", "Did the scorer’s team keep a clean sheet?", (g) => when(knownFinal(g), g.finalAgainst === 0));
  q("thrashing", "result", "strict", "Did the scorer’s team win by three goals or more?", (g) => when(knownFinal(g), g.finalFor - g.finalAgainst >= 3));
  q("lost", "result", "strict", "Did the scorer’s team lose the match?", (g) => when(knownFinal(g), g.finalFor < g.finalAgainst));
  q("btts", "result", "strict", "Did both teams score?", (g) => when(knownFinal(g), g.finalFor > 0 && g.finalAgainst > 0));
  q("one-goal-game", "result", "fuzzy", "Was the match decided by a single goal?", (g) => when(knownFinal(g), Math.abs(g.finalFor - g.finalAgainst) === 1));
  q("only-team-goal", "result", "strict", "Was it the scorer’s team’s only goal of the match?", (g) => when(knownFinal(g), g.finalFor === 1));
  q("scored3", "result", "fuzzy", "Did the scorer’s team score three or more?", (g) => when(knownFinal(g), g.finalFor >= 3));
  q("conceded2", "result", "fuzzy", "Did the opponents score two or more?", (g) => when(knownFinal(g), g.finalAgainst >= 2));
  q("goals3", "result", "fuzzy", "Were there three or more goals in the match?", (g) => when(knownFinal(g), g.finalFor + g.finalAgainst >= 3));

  q("champions", "season", "strict", "Did the scorer’s team win the league that season?", (g) => when(g.seasonComplete && g.teamFinish, g.teamFinish?.pos === 1));
  q("top4", "season", "fuzzy", "Did the scorer’s team finish in the top four that season?", (g) => when(g.seasonComplete && g.teamFinish, g.teamFinish?.pos <= 4));
  q("relegated", "season", "strict", "Were the scorer’s team relegated that season?", (g) => when(g.seasonComplete && g.teamFinish, g.teamFinish?.pos > g.teamFinish?.size - 3));
  q("promoted", "season", "strict", "Were the scorer’s team newly promoted that season?", (g) => g.teamPromoted);
  q("opp-champions", "opponent", "strict", "Did the opponents win the league that season?", (g) => when(g.seasonComplete && g.oppFinish, g.oppFinish?.pos === 1));
  q("opp-relegated", "opponent", "strict", "Were the opponents relegated that season?", (g) => when(g.seasonComplete && g.oppFinish, g.oppFinish?.pos > g.oppFinish?.size - 3));
  q("opp-promoted", "opponent", "strict", "Were the opponents newly promoted that season?", (g) => g.oppPromoted);

  q("opener", "state", "strict", "Was it the first goal of the match (scored at 0–0)?", (g) => when(knownState(g), g.scoreFor === 0 && g.scoreAgainst === 0));
  q("equaliser", "state", "strict", "Was it an equaliser?", (g) => when(knownState(g), g.scoreFor + 1 === g.scoreAgainst));
  q("go-ahead", "state", "strict", "Was the score level just before it, so the goal put the scorer’s team in front?", (g) => when(knownState(g), g.scoreFor === g.scoreAgainst));
  q("extend", "state", "strict", "Were the scorer’s team already winning when it went in?", (g) => when(knownState(g), g.scoreFor > g.scoreAgainst));
  q("consolation", "state", "fuzzy", "Were the scorer’s team two or more goals behind when it went in?", (g) => when(knownState(g), g.scoreAgainst - g.scoreFor >= 2));
  q("winner", "state", "strict", "Was it the winning goal? (In a 3–1 win, that’s the team’s 2nd goal. In a 2–0, it’s the 1st.)", (g) => when(knownState(g) && knownFinal(g), winningGoal(g)));
  q("late-winner", "state", "strict", "Was it a winning goal scored in the 80th minute or later? (In a 3–1 win, the winning goal is the team’s 2nd.)", (g) => when(knownState(g) && knownFinal(g), winningGoal(g) && g.minute >= 80 && g.period !== 1));

  q("brace", "scorer", "strict", "Did the scorer score at least twice in that match?", (g) => g.playerGoalsInMatch >= 2);
  q("hattrick", "scorer", "strict", "Did the scorer get a hat-trick (or more) in that match?", (g) => g.playerGoalsInMatch >= 3);
  q("second-goal", "scorer", "strict", "Had the scorer already scored earlier in that match?", (g) => when(g.playerGoalNumber >= 1, g.playerGoalNumber >= 2));
  POSITIONS.forEach((name, code) => {
    if (code === 0) return;
    q(`pos:${code}`, "scorer", "fuzzy", `Was the scorer a ${name}?${POSITION_NOTES[code]}`, (g) => when(g.position >= 0, g.position === code));
  });
  q("role:centre-back", "scorer", "fuzzy", "Was the scorer a centre-back?", (g) => when(g.role >= 0, g.role === ROLE.centreBack));
  q("role:winger", "scorer", "fuzzy", "Was the scorer a winger?", (g) => when(g.role >= 0, g.role === ROLE.winger));
  q("role:striker", "scorer", "fuzzy", "Was the scorer a centre-forward (a striker)?", (g) => when(g.role >= 0, g.role === ROLE.centreForward));
  q("pos:0", "scorer", "strict", "Was it scored by a goalkeeper?", (g) => when(g.position >= 0, g.position === 0));
  q("season-20", "scorer", "fuzzy", "Did the scorer get 20 or more league goals that season?", (g) => when(g.seasonComplete, g.playerSeasonGoals >= 20));
  q("season-10", "scorer", "fuzzy", "Did the scorer get 10 or more league goals that season?", (g) => when(g.seasonComplete, g.playerSeasonGoals >= 10));
  q("golden-boot", "scorer", "strict", "Was the scorer the Premier League’s top scorer that season?", (g) => when(g.seasonComplete, g.goldenBoot));
  q("only-goal", "scorer", "fuzzy", "Was it the scorer’s only Premier League goal that season?", (g) => when(g.seasonComplete, g.playerSeasonGoals === 1));
  q("prolific", "scorer", "fuzzy", `Has the scorer scored 50 or more Premier League goals ${span}?`, (g) => g.playerCareerGoals >= 50);
  q("centurion", "scorer", "fuzzy", `Has the scorer scored 100 or more Premier League goals ${span}?`, (g) => g.playerCareerGoals >= 100);

  q("head", "technique", "strict", "Was it a header?", (g) => when(g.body >= 0, g.body === 2));
  q("left", "technique", "fuzzy", "Was it scored with the left foot?", (g) => when(g.body >= 0, g.body === 1));
  q("right", "technique", "fuzzy", "Was it scored with the right foot?", (g) => when(g.body >= 0, g.body === 0));
  q("other-body", "technique", "strict", "Did it go in off another body part (chest, knee, shoulder…)?", (g) => when(g.body >= 0, g.body === 3));
  q("penalty", "technique", "strict", "Was it a penalty?", (g) => when(g.situation >= 0, g.situation === 4));
  q("freekick", "technique", "strict", "Was it a direct free-kick?", (g) => when(g.situation >= 0, g.situation === 3));
  q("corner", "technique", "fuzzy", "Did it come from a corner?", (g) => when(g.situation >= 0, g.situation === 1));
  q("setpiece", "technique", "hazy", "Did it come from another set piece (a wide free-kick or a throw-in)?", (g) => when(g.situation >= 0, g.situation === 2));
  q("open-play", "technique", "fuzzy", "Was it scored from open play (not a set piece or penalty)?", (g) => when(g.situation >= 0, g.situation === 0));
  q("outside", "technique", "fuzzy", "Was it scored from outside the box?", (g) => when(g.x >= 0, outsideBox(g)));
  q("six-yard", "technique", "hazy", "Was it scored from inside the six-yard box?", (g) => when(g.x >= 0, sixYardBox(g)));
  q("tight-angle", "technique", "hazy", "Was it scored from a tight angle inside the box?", (g) => when(g.x >= 0, !outsideBox(g) && (g.y < 33 || g.y > 67)));
  q("worldie", "technique", "fuzzy", "Was it a really hard chance (a screamer or wonder goal), not a penalty?", (g) => when(g.xg >= 0, g.situation !== 4 && g.xg < 5));
  q("sitter", "technique", "fuzzy", "Was it a really easy chance (a tap-in), not a penalty?", (g) => when(g.xg >= 0, g.situation !== 4 && g.xg >= 40));
  q("assisted", "technique", "fuzzy", "Did a teammate get an assist for it?", (g) => when(g.assist >= -1 && g.situation >= 0, g.assist >= 0 && g.situation !== 4));
  q("cross", "technique", "fuzzy", "Did the scorer finish a cross?", (g) => when(g.lastAction >= 0, g.lastAction === 1));
  q("throughball", "technique", "hazy", "Was the scorer played through on goal by a pass behind the defence?", (g) => when(g.lastAction >= 0, g.lastAction === 2));
  q("dribble", "technique", "hazy", "Did the scorer beat a player just before shooting?", (g) => when(g.lastAction >= 0, g.lastAction === 3));
  q("rebound", "technique", "hazy", "Was it a rebound after a save or block?", (g) => when(g.lastAction >= 0, g.lastAction === 4));

  q("first-half", "time", "fuzzy", "Was it scored in the first half?", (g) => when(g.period > 0, g.period === 1));
  q("min15", "time", "fuzzy", "Was it scored in the first 15 minutes?", (g) => g.period !== 2 && g.minute <= 15);
  q("min80", "time", "fuzzy", "Was it scored in the 80th minute or later?", (g) => when(g.period !== 0 || g.minute < 45 || g.minute > 50, g.period !== 1 && g.minute >= 80));
  q("stoppage", "time", "strict", "Was it scored in stoppage time at the end of the match (90+)?", (g) => when(g.period !== 0 || g.minute <= 45, g.period !== 1 && g.minute > 90));
  q("ht-stoppage", "time", "strict", "Was it scored in first-half stoppage time (45+)?", (g) => when(g.period !== 0 || g.minute <= 45, g.period === 1 && g.minute > 45));
  for (let a = 0; a < 90; a += 15) {
    const b = a + 15;
    q(`min15:${a}`, "time", "hazy", `Was it scored between the ${a + 1}${ordinal(a + 1)} and ${b}${ordinal(b)} minute${b === 45 ? " (including first-half stoppage time)" : b === 90 ? " (including stoppage time)" : ""}?`, (g) => {
      if (g.period === 0 && g.minute > 44 && g.minute <= 50) return null;
      const effective = g.period === 1 ? Math.min(g.minute, 45) : g.period === 2 ? Math.max(46, Math.min(g.minute, 90)) : g.minute;
      return effective > a && effective <= b;
    });
  }

  q("midweek", "date", "fuzzy", "Was the match played midweek (Monday to Thursday)?", (g) => g.weekday >= 1 && g.weekday <= 4);
  q("boxing-day", "date", "strict", "Was the match played on Boxing Day?", (g) => g.month === 12 && g.day === 26);
  q("festive", "date", "fuzzy", "Was the match played over the festive period (December or January)?", (g) => g.month === 12 || g.month === 1);
  q("early-season", "date", "fuzzy", "Was the match played in August or September?", (g) => g.month === 8 || g.month === 9);
  q("run-in", "date", "fuzzy", "Was the match played in April or May?", (g) => g.month === 4 || g.month === 5);
  q("closed-doors", "date", "strict", "Was it played behind closed doors during Covid?", (g) => closedDoors(g.date));
  for (const m of [8, 9, 10, 11, 12, 1, 2, 3, 4, 5]) q(`month:${m}`, "date", "fuzzy", `Was the match played in ${MONTHS[m - 1]}?`, (g) => g.month === m);

  const seasons = [...new Set(data.goals.map((g) => g.season))].sort((a, b) => a - b);
  for (const s of seasons.slice(1)) q(`from:${s}`, "date", "fuzzy", `Was it scored in ${seasonLabel(s)} or later?`, (g) => g.season >= s);
  return list;
}

function buildFamilies(data) {
  const teamName = (t) => data.teams[t];
  const playerName = (p) => data.players[p];
  return [
    { key: "player", noise: "strict", value: (g) => g.player, text: (v) => `Was it scored by ${playerName(v)}?` },
    { key: "team", noise: "strict", value: (g) => g.team, text: (v) => `Was the scorer playing for ${teamName(v)}?` },
    { key: "opp", noise: "strict", value: (g) => g.opponent, text: (v) => `Was it against ${teamName(v)}?` },
    { key: "season", noise: "fuzzy", value: (g) => g.season, text: (v) => `Was it scored in the ${seasonLabel(v)} season?` },
    { key: "assist", noise: "fuzzy", value: (g) => (g.assist >= 0 && g.situation !== 4 ? g.assist : g.assist === -2 ? null : -1), skip: (v) => v === -1, text: (v) => `Was it set up by ${playerName(v)}?` },
    {
      key: "final",
      noise: "strict",
      value: (g) => (knownFinal(g) ? `${g.finalFor}-${g.finalAgainst}` : null),
      text: (v) => {
        const [f, a] = v.split("-").map(Number);
        return f > a ? `Did the scorer’s team win ${f}–${a}?` : f < a ? `Did the scorer’s team lose ${a}–${f}?` : `Did the match finish ${f}–${a}?`;
      },
    },
    {
      key: "match",
      noise: "strict",
      value: (g) => g.match,
      text: (v, sample) => `Was it in ${teamName(sample.home)} v ${teamName(sample.away)} on ${formatDate(sample.date)}?`,
    },
  ];
}

export function formatDate(date) {
  const y = Math.floor(date / 1e4);
  const m = Math.floor(date / 100) % 100;
  const d = date % 100;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function createEngine(raw, options = {}) {
  const data = decode(raw);
  const questions = buildQuestions(data);
  const excluded = options.excludeFamilies ?? (options.nameQuestions ? [] : NAME_FAMILIES);
  const families = buildFamilies(data).filter((f) => !excluded.includes(f.key));
  const n = data.goals.length;
  const columns = new Map();
  for (const question of questions) {
    const col = new Uint8Array(n);
    data.goals.forEach((g, i) => {
      const v = question.test(g);
      col[i] = v === null || v === undefined ? UNKNOWN : v ? 1 : 0;
    });
    columns.set(question.id, col);
  }
  const familyValues = new Map();
  for (const family of families) familyValues.set(family.key, data.goals.map(family.value));
  return {
    data,
    questions,
    families,
    columns,
    familyValues,
    maxQuestions: options.maxQuestions ?? 21,
    guessThreshold: options.guessThreshold ?? 0.85,
    finalGuesses: options.finalGuesses ?? 3,
    prior: options.prior ?? null,
    variety: options.variety === false ? null : { repeatPenalty: 0.92, pickWithin: 0.04, bonus: { technique: 1.2, scorer: 1.15, time: 1.1 }, ...options.variety },
    random: options.random ?? Math.random,
  };
}

export function resolveQuestion(engine, id) {
  const fixed = engine.questions.find((q) => q.id === id);
  if (fixed) return { ...fixed, column: engine.columns.get(id) };
  const [key, ...rest] = id.split(":");
  const family = engine.families.find((f) => f.key === key);
  if (!family) return null;
  const raw = rest.join(":");
  const values = engine.familyValues.get(key);
  const sampleIndex = values.findIndex((v) => String(v) === raw);
  if (sampleIndex < 0) return null;
  const value = values[sampleIndex];
  const column = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i += 1) column[i] = values[i] === null ? UNKNOWN : values[i] === value ? 1 : 0;
  return { id, group: key, noise: family.noise, text: family.text(value, engine.data.goals[sampleIndex]), column };
}

export function truth(engine, id, goalIndex) {
  const q = resolveQuestion(engine, id);
  if (!q) return null;
  const v = q.column[goalIndex];
  return v === UNKNOWN ? null : v === 1;
}

export function likelihoods(noise) {
  const model = NOISE[noise] ?? NOISE.strict;
  return { yes: model.yes, no: model.no, unknown: model.yes.map((y, i) => (y + model.no[i]) / 2) };
}

export function posterior(engine, steps) {
  const n = engine.data.goals.length;
  const p = engine.prior ? Float64Array.from(engine.prior) : new Float64Array(n).fill(1);
  for (const step of steps) applyStep(engine, p, step);
  normalise(p);
  return p;
}

function normalise(p) {
  let sum = 0;
  for (let i = 0; i < p.length; i += 1) sum += p[i];
  if (sum > 0) for (let i = 0; i < p.length; i += 1) p[i] /= sum;
}

export function applyStep(engine, p, step) {
  const goals = engine.data.goals;
  if (step.kind === "guess") {
    const guessed = goals[step.goal];
    for (let i = 0; i < p.length; i += 1) {
      if (i === step.goal) p[i] = 0;
      else if (step.answer === "same-player" && goals[i].player !== guessed.player) p[i] *= 0.01;
      else if (step.answer === "no" && goals[i].player === guessed.player) p[i] *= 0.7;
    }
    normalise(p);
    return;
  }
  if (step.answer === DONT_KNOW) return;
  const q = resolveQuestion(engine, step.id);
  if (!q) return;
  const lik = likelihoods(q.noise);
  const ly = lik.yes[step.answer];
  const ln = lik.no[step.answer];
  const lu = lik.unknown[step.answer];
  const col = q.column;
  for (let i = 0; i < p.length; i += 1) p[i] *= col[i] === 1 ? ly : col[i] === 0 ? ln : lu;
  normalise(p);
}

function informationGain(m1, m0, mu, lik) {
  const dist = [0, 0, 0, 0, 0];
  for (let a = 0; a < 5; a += 1) dist[a] = m1 * lik.yes[a] + m0 * lik.no[a] + mu * lik.unknown[a];
  return entropy(dist) - (m1 * entropy(lik.yes) + m0 * entropy(lik.no) + mu * entropy(lik.unknown));
}

function resolveGroup(engine, id) {
  const fixed = engine.questions.find((q) => q.id === id);
  return fixed ? fixed.group : id.split(":")[0];
}

export function rankQuestions(engine, steps, p, limit = 1) {
  const asked = new Set(steps.filter((s) => s.kind === "question").map((s) => s.id));
  const groupUse = new Map();
  for (const s of steps) {
    if (s.kind !== "question") continue;
    const group = resolveGroup(engine, s.id);
    groupUse.set(group, (groupUse.get(group) ?? 0) + 1);
  }
  const appeal = (group) => {
    if (!engine.variety) return 1;
    return (engine.variety.bonus[group] ?? 1) * engine.variety.repeatPenalty ** (groupUse.get(group) ?? 0);
  };
  const alive = [];
  for (let i = 0; i < p.length; i += 1) if (p[i] > 1e-9) alive.push(i);
  const scored = [];
  for (const q of engine.questions) {
    if (asked.has(q.id)) continue;
    const col = engine.columns.get(q.id);
    let m1 = 0;
    let mu = 0;
    for (const i of alive) {
      if (col[i] === 1) m1 += p[i];
      else if (col[i] === UNKNOWN) mu += p[i];
    }
    const m0 = Math.max(0, 1 - m1 - mu);
    if (m1 < 1e-4 || m0 < 1e-4) continue;
    const gain = informationGain(m1, m0, mu, likelihoods(q.noise));
    scored.push({ id: q.id, gain, score: gain * appeal(q.group), yesMass: m1 });
  }
  for (const family of engine.families) {
    const values = engine.familyValues.get(family.key);
    const mass = new Map();
    let unknownMass = 0;
    for (const i of alive) {
      const v = values[i];
      if (v === null) unknownMass += p[i];
      else mass.set(v, (mass.get(v) ?? 0) + p[i]);
    }
    const lik = likelihoods(family.noise);
    for (const [v, m1] of mass) {
      if (family.skip?.(v)) continue;
      const id = `${family.key}:${v}`;
      if (asked.has(id)) continue;
      const m0 = Math.max(0, 1 - m1 - unknownMass);
      if (m1 < 1e-4 || m0 < 1e-4) continue;
      const gain = informationGain(m1, m0, unknownMass, lik);
      scored.push({ id, gain, score: gain * appeal(family.key), yesMass: m1 });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => ({ ...s, question: resolveQuestion(engine, s.id) }));
}

export function topGoals(p, k = 5) {
  const best = [];
  for (let i = 0; i < p.length; i += 1) {
    if (best.length < k || p[i] > best[best.length - 1].p) {
      best.push({ goal: i, p: p[i] });
      best.sort((a, b) => b.p - a.p);
      if (best.length > k) best.pop();
    }
  }
  return best;
}

export const questionCount = (steps) => steps.filter((s) => s.kind === "question").length;

export function nextMove(engine, steps, p = posterior(engine, steps)) {
  const asked = questionCount(steps);
  const [lead] = topGoals(p, 1);
  const outOfQuestions = asked >= engine.maxQuestions;
  let trailingGuesses = 0;
  for (let i = steps.length - 1; i >= 0 && steps[i].kind === "guess"; i -= 1) trailingGuesses += 1;
  if (outOfQuestions && trailingGuesses >= engine.finalGuesses) return { kind: "beaten" };
  if (lead && (lead.p >= engine.guessThreshold || outOfQuestions)) return { kind: "guess", goal: lead.goal, p: lead.p };
  const ranked = rankQuestions(engine, steps, p, 8);
  if (!ranked.length) return lead ? { kind: "guess", goal: lead.goal, p: lead.p } : { kind: "beaten" };
  const cutoff = ranked[0].score * (1 - (engine.variety?.pickWithin ?? 0));
  const close = ranked.filter((r) => r.score >= cutoff);
  const best = close[Math.floor(engine.random() * close.length)];
  return { kind: "question", question: best.question, gain: best.gain };
}

export function describeGoal(engine, index) {
  const g = engine.data.goals[index];
  const { teams, players } = engine.data;
  const how = g.situation === 4 ? "Penalty" : g.situation === 3 ? "Direct free-kick" : g.body === 2 ? "Header" : g.body === 3 ? "Off the body" : g.body === 1 ? "Left-footed finish" : g.body === 0 ? "Right-footed finish" : "Goal";
  const where = g.situation === 4 || g.x < 0 ? "" : outsideBox(g) ? " from outside the box" : sixYardBox(g) ? " from inside the six-yard box" : " from inside the box";
  const assist = g.assist >= 0 && g.situation !== 4 ? `, assisted by ${players[g.assist]}` : "";
  const corner = g.situation === 1 ? " (from a corner)" : "";
  return {
    player: players[g.player],
    team: teams[g.team],
    opponent: teams[g.opponent],
    scoreline: `${teams[g.home]} ${g.homeGoals}–${g.awayGoals} ${teams[g.away]}`,
    minute: g.clock,
    date: formatDate(g.date),
    season: seasonLabel(g.season),
    detail: `${how}${where}${assist}${corner}.`,
    stateBefore: g.scoreFor >= 0 ? `${g.scoreFor}–${g.scoreAgainst}` : "unknown",
    xg: g.xg >= 0 ? g.xg / 100 : null,
    x: g.x,
    y: g.y,
  };
}

export function narrowing(engine, steps) {
  const goals = engine.data.goals;
  const misses = new Uint8Array(goals.length);
  const fits = [goals.length];
  let count = goals.length;
  const mark = (i) => {
    if (misses[i] === 0) count -= 1;
    if (misses[i] < 255) misses[i] += 1;
  };
  for (const step of steps) {
    if (step.kind === "guess") {
      const guessed = goals[step.goal];
      for (let i = 0; i < goals.length; i += 1) {
        if (i === step.goal || (step.answer === "same-player" && goals[i].player !== guessed.player)) mark(i);
      }
    } else if (step.answer !== DONT_KNOW) {
      const q = resolveQuestion(engine, step.id);
      if (q) {
        const saidYes = step.answer <= PROBABLY;
        for (let i = 0; i < goals.length; i += 1) {
          if (q.column[i] !== UNKNOWN && (q.column[i] === 1) !== saidYes) mark(i);
        }
      }
    }
    fits.push(count);
  }
  let allButOne = 0;
  for (const m of misses) if (m <= 1) allButOne += 1;
  return { fits, current: count, ruledOutLast: fits.length > 1 ? fits.at(-2) - count : 0, allButOne };
}

export function goalChances(engine, steps, goalIndex) {
  const n = engine.data.goals.length;
  const p = engine.prior ? Float64Array.from(engine.prior) : new Float64Array(n).fill(1);
  normalise(p);
  const start = p[goalIndex];
  const rows = [];
  for (const step of steps) {
    const before = p[goalIndex];
    applyStep(engine, p, step);
    if (step.kind === "question") rows.push({ before, after: p[goalIndex] });
  }
  return { start, rows };
}

export function checkAnswers(engine, steps, goalIndex) {
  const rows = [];
  for (const step of steps) {
    if (step.kind !== "question") continue;
    const number = rows.length + 1;
    const question = resolveQuestion(engine, step.id).text;
    const answer = ANSWERS[step.answer];
    const t = truth(engine, step.id, goalIndex);
    const data = t === null ? "Not recorded" : t ? "Yes" : "No";
    const verdict = step.answer === DONT_KNOW ? "skipped" : t === null ? "unrecorded" : (step.answer <= PROBABLY) === t ? "match" : "wrong";
    rows.push({ number, question, answer, data, verdict });
  }
  return { rows, wrong: rows.filter((r) => r.verdict === "wrong"), unknown: rows.filter((r) => r.verdict === "unrecorded").length };
}
