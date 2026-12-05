import { applyStep, checkAnswers, createEngine, describeGoal, goalChances, narrowing, nextMove, posterior, questionCount, rankQuestions, seasonLabel, topGoals } from "./engine/engine.js";

const app = document.getElementById("app");
const board = document.getElementById("board");
const thinkingPanel = document.getElementById("thinking");
const thinkingToggle = document.getElementById("show-thinking");
const eye = document.querySelector(".eye");

const state = { engine: null, steps: [], history: [], p: null, move: null, phase: "intro", reveal: null };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};

function blink() {
  eye.classList.add("blink");
  setTimeout(() => eye.classList.remove("blink"), 220);
}

function confidence() {
  if (!state.p) return 0;
  return topGoals(state.p, 1)[0]?.p ?? 0;
}

function effectiveCandidates(p) {
  let h = 0;
  for (const v of p) if (v > 0) h -= v * Math.log2(v);
  return 2 ** h;
}

const OPTA_X_TO_PITCH = [
  [50, 8],
  [83, 43.5],
  [88.5, 49],
  [94.2, 54.5],
  [100, 60],
];
const OPTA_Y_TO_PITCH = [
  [0, 72],
  [21.1, 58.16],
  [36.8, 47.16],
  [50, 38],
  [63.2, 28.84],
  [78.9, 17.84],
  [100, 4],
];

function interpolate(points, v) {
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (v <= x1) return y0 + ((Math.max(v, x0) - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points.at(-1)[1];
}

function shotMap(goal) {
  if (goal.x < 50 || goal.y < 0) return "";
  const cx = interpolate(OPTA_X_TO_PITCH, goal.x);
  const cy = interpolate(OPTA_Y_TO_PITCH, goal.y);
  return `
    <svg class="pitch" viewBox="0 0 66 76" role="img" aria-label="Where the shot was taken from, attacking the goal on the right">
      <rect class="grass" x="0" y="0" width="66" height="76" rx="2" />
      <g class="lines">
        <rect x="8" y="4" width="52" height="68" />
        <path d="M60 17.84H43.5v40.32H60M60 28.84h-5.5v18.32H60M60 34.34h1.6v7.32H60" />
        <path d="M43.5 30.69A9.15 9.15 0 0 0 43.5 45.31M8 28.85A9.15 9.15 0 0 1 8 47.15" />
        <circle cx="49" cy="38" r="0.4" />
      </g>
      <circle class="ring" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.6" />
      <circle class="shot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="1.4" />
    </svg>`;
}

const fmt = (n) => n.toLocaleString("en-GB");

function narrowingLine(n) {
  if (state.steps.length === 0) return `<p class="narrow">All <b>${fmt(n.current)}</b> goals are still in play.</p>`;
  const last = state.steps.at(-1);
  const what = last.kind === "guess" ? "That guess" : "That answer";
  const ruled = n.ruledOutLast > 0 ? `${what} ruled out <b>${fmt(n.ruledOutLast)}</b>.` : `${what} didn’t rule any out.`;
  if (n.current === 0) return `<p class="narrow">No goal matches every answer, so one may be off. <b>${fmt(n.allButOne)}</b> match all but one. ${ruled}</p>`;
  return `<p class="narrow"><b>${fmt(n.current)}</b> ${n.current === 1 ? "goal still matches" : "goals still match"} every answer. ${ruled}</p>`;
}

function narrowingChart() {
  const { fits } = narrowing(state.engine, state.steps);
  if (fits.length < 2) return "";
  const width = 300;
  const height = 70;
  const top = Math.log10(fits[0] + 1);
  const point = (v, i) => [8 + (i / (fits.length - 1)) * (width - 16), 8 + (1 - Math.log10(v + 1) / top) * (height - 16)];
  const pts = fits.map(point);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const dots = pts.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.4"><title>${i === 0 ? "Start" : `After step ${i}`}: ${fmt(fits[i])} goals</title></circle>`).join("");
  const trail = fits.length > 8 ? [...fits.slice(0, 4).map(fmt), "…", ...fits.slice(-3).map(fmt)] : fits.map(fmt);
  return `
    <figure class="narrowing">
      <figcaption>How it narrowed down</figcaption>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Goals matching every answer: ${fits.map(fmt).join(", ")}">
        <path class="trend" d="${line}" />
        <g class="dots">${dots}</g>
      </svg>
      <p class="trail">${trail.join(" → ")}</p>
    </figure>`;
}

function goalCard(index) {
  const d = describeGoal(state.engine, index);
  const g = state.engine.data.goals[index];
  const { teams } = state.engine.data;
  const chars = Math.max(6, ...d.player.split(/\s+/).map((w) => w.length));
  return `
    <div class="goal">
      <p class="player" style="--chars:${chars}">${esc(d.player)}</p>
      <p class="team">for ${esc(d.team)}</p>
      <p class="score" data-scoreline="${esc(d.scoreline)}" aria-label="${esc(d.scoreline)}"><span>${esc(teams[g.home])}</span><b>${g.homeGoals}-${g.awayGoals}</b><span>${esc(teams[g.away])}</span></p>
      <p class="when">${esc(d.minute)} · ${esc(d.date)} · ${esc(d.season)}</p>
      <p class="detail">${esc(d.detail)}</p>
      ${shotMap(d)}
    </div>`;
}

function coverageEnd() {
  const goals = state.engine.data.goals;
  const last = goals.reduce((max, g) => Math.max(max, g.season), 0);
  const finished = goals.some((g) => g.season === last && g.seasonComplete);
  return finished ? `the end of <b>${seasonLabel(last)}</b>` : "now";
}

function credit(source) {
  const link = source.match(/^(.*) \((https:\/\/[^)\s]+)\)$/);
  return link ? `<a href="${esc(link[2])}" rel="noopener">${esc(link[1])}</a>` : esc(source);
}

function renderIntro() {
  const stats = store.get("second-sight-stats", { played: 0, found: 0, questions: 0 });
  const meta = state.engine.data.meta;
  app.innerHTML = `
    <p class="headline">Think of any Premier League goal.</p>
    <p class="lede">Any goal from <b>2014/15</b> to ${coverageEnd()}. Not an own goal. Keep it in your head.</p>
    <p class="lede muted">I’ll ask up to ${state.engine.maxQuestions} questions. Answer as best you can. I can cope with the odd wrong answer.</p>
    <div class="stack"><button class="primary" data-action="start">I’ve got one</button></div>
    ${stats.played ? `<div class="stats"><div><small>Played</small><span class="led">${stats.played}</span></div><div><small>Found</small><span class="led">${stats.found}</span></div><div><small>Avg questions</small><span class="led">${stats.found ? (stats.questions / stats.found).toFixed(1) : "–"}</span></div></div>` : ""}
  `;
  document.getElementById("coverage").textContent = `${meta.goals.toLocaleString("en-GB")} goals · up to ${formatYmd(meta.latestMatch)}`;
  document.getElementById("credits").innerHTML = `Data: ${(meta.sources ?? []).map(credit).join(" · ")}`;
}

function formatYmd(n) {
  const s = String(n);
  return new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function renderBoard() {
  const max = state.engine.maxQuestions;
  const playing = state.phase !== "intro" && state.p !== null;
  const asked = playing ? questionCount(state.steps) : 0;
  const n = playing ? narrowing(state.engine, state.steps) : null;
  const left = n ? n.current : state.engine.data.goals.length;
  const shown = state.phase === "question" ? asked + 1 : asked;
  const pct = playing ? Math.round(confidence() * 100) : 0;
  const live = state.phase === "question" || state.phase === "guess";
  board.innerHTML = `
    <div class="cells">
      <div><small>Question</small><span class="led">${shown}/${max}</span></div>
      <div><small>Goals left</small><span class="led">${fmt(left)}</span></div>
      <div><small>Confidence</small><span class="led">${pct}%</span></div>
    </div>
    <div class="segs" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<i${i < asked ? ' class="on"' : ""}></i>`).join("")}</div>
    ${live ? narrowingLine(n) : ""}`;
}

function renderQuestion() {
  const asked = questionCount(state.steps);
  app.innerHTML = `
    <p class="question${state.move.question.text.length > 80 ? " long" : state.move.question.text.length > 50 ? " medium" : ""}" data-q="${asked + 1}">${esc(state.move.question.text)}</p>
    <div class="answers">
      <button class="yes" data-answer="0">Yes</button>
      <button class="no" data-answer="4">No</button>
      <button data-answer="1">Probably</button>
      <button data-answer="3">Probably not</button>
      <button class="wide" data-answer="2">Don’t know</button>
    </div>
    <div class="row"><button class="ghost" data-action="undo" ${state.history.length ? "" : "disabled"}>↶ Undo</button><button class="ghost" data-action="restart">Start again</button></div>
  `;
}

function renderGuess() {
  const asked = questionCount(state.steps);
  app.innerHTML = `
    <p class="kicker">After ${asked} question${asked === 1 ? "" : "s"}, you’re thinking of…</p>
    ${goalCard(state.move.goal)}
    <div class="stack">
      <button class="primary" data-guess="yes">Yes, that’s it!</button>
      <button data-guess="same-player">Right scorer, wrong goal</button>
      <button data-guess="no">No, keep going</button>
    </div>
    <div class="row"><button class="ghost" data-action="undo">↶ Undo last answer</button></div>
  `;
}

const MARKS = { match: "✓", wrong: "✗", unrecorded: "–", skipped: "–" };

function chanceText(p) {
  const pct = p * 100;
  if (pct >= 99.95) return "100%";
  if (pct >= 10) return `${pct.toFixed(0)}%`;
  if (pct >= 1) return `${pct.toFixed(1)}%`;
  if (pct >= 0.01) return `${pct.toFixed(2)}%`;
  return "<0.01%";
}

function changeText(ratio) {
  if (ratio >= 10) return `×${Math.round(ratio)}`;
  if (ratio >= 0.1) return `×${ratio.toFixed(1)}`;
  return `×${ratio.toPrecision(1)}`;
}

function chanceCell(chance) {
  if (!chance) return "";
  const ratio = chance.before > 0 ? chance.after / chance.before : 1;
  const direction = ratio > 1.05 ? "up" : ratio < 0.95 ? "down" : "flat";
  return `<div class="chance"><span>${chanceText(chance.after)}</span><small class="${direction}">${direction === "flat" ? "no change" : changeText(ratio)}</small></div>`;
}

function answerCheck(goal, won) {
  const { rows, wrong, unknown } = checkAnswers(state.engine, state.steps, goal);
  const chances = goalChances(state.engine, state.steps, goal);
  const checked = rows.length - unknown - rows.filter((r) => r.verdict === "skipped").length;
  const matched = checked - wrong.length;
  const summary = !rows.length
    ? ""
    : !checked
      ? "None of your answers could be checked against the data."
      : !wrong.length
      ? `All ${checked} answer${checked === 1 ? "" : "s"} the data could check matched it.${won ? "" : " That one beat me fair and square."}`
      : `${matched} of ${checked} answers matched the data. ${wrong.length === 1 ? `Q${wrong[0].number} didn’t` : `${wrong.length} didn’t`}${won ? ", but I got there anyway." : ", which sent me the wrong way."}`;
  return `
    <h3 class="section-title">Your answers vs the data</h3>
    <p class="check-summary">${summary}</p>
    ${rows.length ? `<p class="chance-note">The right column shows how likely I thought this goal was after each answer. I started at 1 in ${Math.round(1 / chances.start).toLocaleString("en-GB")}, and I guess once I reach ${Math.round(state.engine.guessThreshold * 100)}%.</p>` : ""}
    <ol class="answer-check">${rows
      .map(
        (r, i) => `<li class="${r.verdict}"><span class="mark" aria-hidden="true">${MARKS[r.verdict]}</span><div><p class="cq"><b>Q${r.number}</b> ${esc(r.question)}</p><p class="ca">You said ${esc(r.answer)} · Data says ${esc(r.data)}</p></div>${chanceCell(chances.rows[i])}</li>`,
      )
      .join("")}</ol>`;
}

function fitTag(goal) {
  const { wrong } = checkAnswers(state.engine, state.steps, goal);
  const scorer = state.engine.data.goals[goal].player;
  const wrongScorer = state.steps.some((s) => s.kind === "guess" && s.answer === "same-player" && state.engine.data.goals[s.goal].player !== scorer);
  const misses = wrong.map((w) => `Q${w.number}`);
  if (wrongScorer) misses.push("scorer");
  if (!misses.length) return `<span class="fit ok">fits every answer</span>`;
  return `<span class="fit off">${misses.length} off: ${misses.join(", ")}</span>`;
}

function renderWon() {
  const asked = questionCount(state.steps);
  app.innerHTML = `
    <p class="kicker">Mind read in</p>
    <p class="big">${asked} question${asked === 1 ? "" : "s"}</p>
    ${goalCard(state.move.goal)}
    ${narrowingChart()}
    <div class="stack"><button class="primary" data-action="restart">Play again</button></div>
    ${answerCheck(state.move.goal, true)}
  `;
}

function renderLost() {
  const r = state.reveal;
  const players = r.query.trim().length >= 2 ? scorerMatches(r.query) : [];
  const seasons = r.player === null ? [] : [...new Set(state.engine.data.goals.filter((g) => g.player === r.player).map((g) => g.season))].sort((a, b) => b - a);
  const goals = r.player === null || r.season === null ? [] : state.engine.data.goals.filter((g) => g.player === r.player && g.season === r.season);
  let check = "";
  if (r.goal !== null) {
    check = `
      ${goalCard(r.goal)}
      ${answerCheck(r.goal, false)}
      <div class="stack"><button class="primary" data-action="restart">Play again</button></div>`;
  }
  app.innerHTML = `
    <p class="kicker">Full time</p>
    <p class="headline">You beat me.</p>
    <p class="lede">Which goal was it? I’ll check your answers against the data.</p>
    ${narrowingChart()}
    ${
      r.goal === null
        ? `<div class="form">
      <label for="scorer">Scorer</label>
      <input id="scorer" autocomplete="off" placeholder="Start typing a name" value="${esc(r.query)}" />
      ${r.player === null && players.length ? `<div class="options">${players.map((p) => `<button data-player="${p.id}">${esc(p.name)}</button>`).join("")}</div>` : ""}
      ${r.player === null && r.query.trim().length >= 2 && !players.length ? `<p class="muted">No scorer with that name. Own goals aren’t included.</p>` : ""}
      ${
        seasons.length
          ? `<label for="season">Season</label><select id="season"><option value="">Choose a season</option>${seasons.map((s) => `<option value="${s}" ${s === r.season ? "selected" : ""}>${seasonLabel(s)}</option>`).join("")}</select>`
          : ""
      }
      ${
        goals.length
          ? `<label for="goal">Goal</label><select id="goal"><option value="">Choose the goal</option>${goals
              .map((g) => {
                const d = describeGoal(state.engine, g.index);
                return `<option value="${g.index}">${esc(d.scoreline)} · ${esc(d.minute)} · ${esc(d.date)}</option>`;
              })
              .join("")}</select>`
          : ""
      }
    </div>
    <div class="row"><button class="ghost" data-action="restart">Skip, play again</button></div>`
        : check
    }
  `;
  const input = document.getElementById("scorer");
  if (input && r.focus) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
}

function scorerMatches(query) {
  const q = query.trim().toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
  const scored = new Set(state.engine.data.goals.map((g) => g.player));
  return state.engine.data.players
    .map((name, id) => ({ name, id, key: name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "") }))
    .filter((p) => scored.has(p.id) && p.key.includes(q))
    .slice(0, 10);
}

function renderThinking() {
  if (!thinkingToggle.checked || !state.p || state.phase === "intro") {
    thinkingPanel.hidden = true;
    return;
  }
  const top = topGoals(state.p, 6);
  const next = state.phase === "question" ? rankQuestions(state.engine, state.steps, state.p, 4) : [];
  thinkingPanel.hidden = false;
  thinkingPanel.innerHTML = `
    <h2>Leading goals</h2>
    <ol>${top
      .map((t) => {
        const d = describeGoal(state.engine, t.goal);
        return `<li><span class="bar" style="width:${Math.max(2, Math.round(t.p * 120))}px"></span>${(t.p * 100).toFixed(t.p < 0.01 ? 2 : 1)}% · ${esc(d.player)} · ${esc(d.scoreline)} · ${esc(d.minute)} · ${esc(d.date)} ${fitTag(t.goal)}</li>`;
      })
      .join("")}</ol>
    ${((n) => `<p class="muted">About ${n.toLocaleString("en-GB")} goal${n === 1 ? "" : "s"} still in the running.</p>`)(Math.max(1, Math.round(effectiveCandidates(state.p))))}
    ${next.length ? `<h2>Best next questions</h2><ol>${next.map((n) => `<li>${esc(n.question.text)} <span class="muted">(${n.gain.toFixed(2)} bits, ${Math.round(n.yesMass * 100)}% yes)</span></li>`).join("")}</ol>` : ""}
  `;
}

function render() {
  if (state.phase === "intro") renderIntro();
  else if (state.phase === "question") renderQuestion();
  else if (state.phase === "guess") renderGuess();
  else if (state.phase === "won") renderWon();
  else if (state.phase === "lost") renderLost();
  renderBoard();
  renderThinking();
}

function advance() {
  state.move = nextMove(state.engine, state.steps, state.p);
  if (state.move.kind === "question") state.phase = "question";
  else if (state.move.kind === "guess") state.phase = "guess";
  else finish(false);
  blink();
  render();
}

function finish(found) {
  const stats = store.get("second-sight-stats", { played: 0, found: 0, questions: 0 });
  stats.played += 1;
  if (found) {
    stats.found += 1;
    stats.questions += questionCount(state.steps);
  }
  store.set("second-sight-stats", stats);
  state.phase = found ? "won" : "lost";
  state.reveal = { query: "", player: null, season: null, goal: null, focus: false };
}

function remember() {
  state.history.push({ steps: [...state.steps], move: state.move, phase: state.phase });
}

function start() {
  state.steps = [];
  state.history = [];
  state.p = posterior(state.engine, []);
  advance();
}

function answer(value) {
  const step = { kind: "question", id: state.move.question.id, answer: value };
  remember();
  state.steps.push(step);
  applyStep(state.engine, state.p, step);
  advance();
}

function respondToGuess(kind) {
  if (kind === "yes") {
    finish(true);
    render();
    return;
  }
  const step = { kind: "guess", goal: state.move.goal, answer: kind };
  remember();
  state.steps.push(step);
  applyStep(state.engine, state.p, step);
  advance();
}

function undo() {
  if ((state.phase !== "question" && state.phase !== "guess") || !state.history.length) return;
  const previous = state.history.pop();
  state.steps = previous.steps;
  state.move = previous.move;
  state.phase = previous.phase;
  state.p = posterior(state.engine, state.steps);
  blink();
  render();
}

app.addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (!target) return;
  if (target.dataset.answer !== undefined) answer(Number(target.dataset.answer));
  else if (target.dataset.guess) respondToGuess(target.dataset.guess);
  else if (target.dataset.player !== undefined) {
    state.reveal.player = Number(target.dataset.player);
    state.reveal.query = state.engine.data.players[state.reveal.player];
    state.reveal.focus = false;
    render();
  } else if (target.dataset.action === "start") start();
  else if (target.dataset.action === "undo") undo();
  else if (target.dataset.action === "restart") {
    state.phase = "intro";
    state.p = null;
    render();
  }
});

app.addEventListener("input", (event) => {
  if (event.target.id !== "scorer") return;
  state.reveal = { query: event.target.value, player: null, season: null, goal: null, focus: true };
  render();
});

app.addEventListener("change", (event) => {
  if (event.target.id === "season") {
    state.reveal.season = event.target.value ? Number(event.target.value) : null;
    state.reveal.focus = false;
    render();
  } else if (event.target.id === "goal" && event.target.value) {
    state.reveal.goal = Number(event.target.value);
    render();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.target.matches("input, select")) return;
  if (event.key === "Backspace") return undo();
  if (state.phase !== "question") return;
  const keys = { y: 0, p: 1, d: 2, "?": 2, u: 3, n: 4 };
  if (event.key in keys) answer(keys[event.key]);
});

thinkingToggle.checked = store.get("second-sight-thinking", false);
thinkingToggle.addEventListener("change", () => {
  store.set("second-sight-thinking", thinkingToggle.checked);
  renderThinking();
});

fetch("data/goals.json")
  .then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  })
  .then((raw) => {
    state.engine = createEngine(raw);
    render();
  })
  .catch((error) => {
    app.innerHTML = `<p class="lede">The goal archive didn’t load (${esc(error.message)}). Serve the <code>web</code> folder over HTTP and refresh.</p>`;
  });

