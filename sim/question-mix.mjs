import { readFileSync } from "node:fs";
import * as E from "../docs/engine/engine.js";

const games = Number(process.argv[2] ?? 300);
const transcripts = Number(process.argv[3] ?? 2);
const engine = E.createEngine(JSON.parse(readFileSync(new URL("../docs/data/goals.json", import.meta.url))));
let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const byGroup = {};
const byId = {};
let total = 0;
for (let k = 0; k < games; k += 1) {
  const secret = Math.floor(rnd() * engine.data.goals.length);
  const steps = [];
  const p = E.posterior(engine, []);
  const lines = [];
  for (let guard = 0; guard < 60; guard += 1) {
    const move = E.nextMove(engine, steps, p);
    if (move.kind !== "question") {
      if (move.kind === "guess" && move.goal !== secret) {
        const step = { kind: "guess", goal: move.goal, answer: engine.data.goals[move.goal].player === engine.data.goals[secret].player ? "same-player" : "no" };
        lines.push(`  guess (wrong): ${E.describeGoal(engine, move.goal).player}`);
        steps.push(step);
        E.applyStep(engine, p, step);
        continue;
      }
      if (move.kind === "guess") lines.push(`  GUESS: ${E.describeGoal(engine, move.goal).player} ✓`);
      break;
    }
    const t = E.truth(engine, move.question.id, secret);
    const answer = t === null ? 2 : t ? 0 : 4;
    byGroup[move.question.group] = (byGroup[move.question.group] ?? 0) + 1;
    byId[move.question.id] = (byId[move.question.id] ?? 0) + 1;
    lines.push(`  ${E.questionCount(steps) + 1}. ${move.question.text} → ${E.ANSWERS[answer]}`);
    const step = { kind: "question", id: move.question.id, answer };
    steps.push(step);
    E.applyStep(engine, p, step);
  }
  total += 1;
  if (k < transcripts) {
    const d = E.describeGoal(engine, secret);
    console.log(`\n${d.player} · ${d.scoreline} · ${d.minute} · ${d.date}\n${lines.join("\n")}`);
  }
}
const fmt = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / total).toFixed(2)}`).join(" | ");
console.log(`\nQuestions per game by group: ${fmt(byGroup)}`);
console.log(`\nMost-used questions: ${fmt(Object.fromEntries(Object.entries(byId).sort((a, b) => b[1] - a[1]).slice(0, 25)))}`);
