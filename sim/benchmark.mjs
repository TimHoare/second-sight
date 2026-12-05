import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import * as mine from "../docs/engine/engine.js";

const ROOT = new URL("../", import.meta.url);
const ERROR_RATES = {
  strict: { flip: 0.02, dontKnow: 0.01 },
  fuzzy: { flip: 0.06, dontKnow: 0.08 },
  hazy: { flip: 0.12, dontKnow: 0.25 },
};

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HEDGE_RATE = { strict: 0.1, fuzzy: 0.35, hazy: 0.5 };

let errorScale = 1;

function answerFor(truthValue, noise, answerer, random, dontKnowLeft) {
  const hedges = answerer === "hedger" && random() < HEDGE_RATE[noise];
  if (truthValue === null) return dontKnowLeft > 0 ? 2 : random() < 0.5 ? (hedges ? 1 : 0) : hedges ? 3 : 4;
  if (answerer === "perfect") return truthValue ? 0 : 4;
  const rates = ERROR_RATES[noise];
  if (dontKnowLeft > 0 && random() < Math.min(1, rates.dontKnow * errorScale)) return 2;
  const flipped = random() < Math.min(0.5, rates.flip * errorScale) ? !truthValue : truthValue;
  return flipped ? (hedges ? 1 : 0) : hedges ? 3 : 4;
}

function playMine(engine, secret, answerer, random, mode) {
  const steps = [];
  const p = mine.posterior(engine, []);
  let wrongGuesses = 0;
  for (let guard = 0; guard < 80; guard += 1) {
    const move = mine.nextMove(engine, steps, p);
    if (move.kind === "beaten") return { solved: false, questions: mine.questionCount(steps), wrongGuesses };
    if (move.kind === "guess") {
      if (move.goal === secret) return { solved: true, questions: mine.questionCount(steps), wrongGuesses };
      wrongGuesses += 1;
      const step = { kind: "guess", goal: move.goal, answer: engine.data.goals[move.goal].player === engine.data.goals[secret].player ? "same-player" : "no" };
      steps.push(step);
      mine.applyStep(engine, p, step);
      continue;
    }
    const t = mine.truth(engine, move.question.id, secret);
    const answer = answerFor(t, move.question.noise, answerer, random, mode === "limited-dk" ? 3 - steps.filter((s) => s.answer === 2).length : Infinity);
    const step = { kind: "question", id: move.question.id, answer };
    steps.push(step);
    mine.applyStep(engine, p, step);
  }
  return { solved: false, questions: mine.questionCount(steps), wrongGuesses };
}

function runWorker({ engineName, answerer, goals, seed, options, scale }) {
  errorScale = scale;
  const raw = JSON.parse(readFileSync(new URL("docs/data/goals.json", ROOT)));
  const engine = mine.createEngine(raw, { ...options, random: rng(seed + goals[0]) });
  const results = [];
  for (const goal of goals) {
    const random = rng(seed * 100003 + goal);
    const r = playMine(engine, goal, answerer, random, options?.mode);
    results.push({ goal, ...r });
  }
  return results;
}

if (!isMainThread) {
  parentPort.postMessage(runWorker(workerData));
} else {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
  const sample = Number(args.sample ?? 1000);
  const seed = Number(args.seed ?? 7);
  const engines = ["mine"];
  const answerers = (args.answerers ?? "perfect,human").split(",");
  const options = { guessThreshold: args.threshold ? Number(args.threshold) : undefined, maxQuestions: args.max ? Number(args.max) : undefined, finalGuesses: args.final ? Number(args.final) : undefined, variety: args.variety === "off" ? false : undefined, excludeFamilies: args.exclude === undefined ? undefined : args.exclude.split(",").filter(Boolean), mode: args.mode };
  const scale = Number(args.scale ?? 1);
  const total = JSON.parse(readFileSync(new URL("docs/data/goals.json", ROOT))).goals.m.length;
  const random = rng(seed);
  const goals = args.all ? Array.from({ length: total }, (_, i) => i) : Array.from({ length: sample }, () => Math.floor(random() * total));
  const threads = Math.max(1, availableParallelism() - 1);
  const summary = {};
  for (const engineName of engines) {
    for (const answerer of answerers) {
      const started = Date.now();
      const chunks = Array.from({ length: threads }, (_, k) => goals.filter((_, i) => i % threads === k));
      const parts = await Promise.all(
        chunks.map(
          (chunk) =>
            new Promise((resolve, reject) => {
              const w = new Worker(new URL(import.meta.url), { workerData: { engineName, answerer, goals: chunk, seed, options, scale } });
              w.once("message", resolve);
              w.once("error", reject);
            }),
        ),
      );
      const results = parts.flat();
      const solved = results.filter((r) => r.solved);
      const qs = solved.map((r) => r.questions).sort((a, b) => a - b);
      const hist = {};
      for (const r of results) {
        const key = r.solved ? String(r.questions) : "failed";
        hist[key] = (hist[key] ?? 0) + 1;
      }
      const key = `${engineName}/${answerer}`;
      summary[key] = {
        games: results.length,
        solvedRate: solved.length / results.length,
        meanQuestions: qs.reduce((a, b) => a + b, 0) / Math.max(1, qs.length),
        medianQuestions: qs[Math.floor(qs.length / 2)],
        p90Questions: qs[Math.floor(qs.length * 0.9)],
        meanWrongGuesses: results.reduce((a, r) => a + r.wrongGuesses, 0) / results.length,
        histogram: hist,
        seconds: (Date.now() - started) / 1000,
      };
      const s = summary[key];
      console.log(`${key.padEnd(16)} solved ${(s.solvedRate * 100).toFixed(1)}%  mean ${s.meanQuestions.toFixed(2)}  median ${s.medianQuestions}  p90 ${s.p90Questions}  wrong guesses/game ${s.meanWrongGuesses.toFixed(2)}  (${s.seconds.toFixed(0)}s)`);
    }
  }
  if (args.out) writeFileSync(args.out, JSON.stringify({ sample: goals.length, seed, scale, options, summary }, null, 2));
}
