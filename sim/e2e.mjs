import { readFileSync, writeFileSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
import * as E from "../docs/engine/engine.js";

const url = process.argv[2] ?? "http://127.0.0.1:8765/";
const games = Number(process.argv[3] ?? 3);
const shotDir = process.argv[4];
const raw = JSON.parse(readFileSync(new URL("../docs/data/goals.json", import.meta.url)));
const engine = E.createEngine(raw);

const browser = await launch({ port: 9341 });
const ev = browser.evaluate;
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
const click = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);

async function waitFor(sel, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await ev(`!!document.querySelector(${JSON.stringify(sel)})`)) return;
    await sleep(50);
  }
  throw new Error(`timed out waiting for ${sel}`);
}

if (shotDir) await browser.send("Emulation.setDeviceMetricsOverride", { width: 700, height: 1300, deviceScaleFactor: 1, mobile: false });
await browser.goto(url);
await waitFor('[data-action="start"]');
const textToId = new Map(engine.questions.map((q) => [q.text, q.id]));
for (const family of engine.families) {
  for (const v of new Set(engine.familyValues.get(family.key))) {
    if (v === null) continue;
    const q = E.resolveQuestion(engine, `${family.key}:${v}`);
    if (q) textToId.set(q.text, q.id);
  }
}
const goalKey = (d) => `${d.player}|${d.scoreline}|${d.minute}|${d.date}`;
const goalByKey = new Map(engine.data.goals.map((g) => [goalKey(E.describeGoal(engine, g.index)), g.index]));

let failures = 0;
for (let gameNo = 0; gameNo < games; gameNo += 1) {
  const secret = process.env.SECRET ? Number(process.env.SECRET) : Math.floor(Math.random() * engine.data.goals.length);
  const d = E.describeGoal(engine, secret);
  console.log(`\nGame ${gameNo + 1}: thinking of ${d.player} (${d.team}) · ${d.scoreline} · ${d.minute} · ${d.date}`);
  await waitFor('[data-action="start"]');
  await click('[data-action="start"]');
  let asked = 0;
  for (let guard = 0; guard < 60; guard += 1) {
    await waitFor(".question, [data-guess], #scorer");
    if (await ev(`!!document.querySelector(".question")`)) {
      const shown = await text(".question");
      const id = textToId.get(shown);
      if (!id) throw new Error(`unknown question on page: ${shown}`);
      const t = E.truth(engine, id, secret);
      const answer = t === null ? 2 : t ? 0 : 4;
      asked += 1;
      if (shotDir && asked === 4 && gameNo === 0) writeFileSync(`${shotDir}/question-${gameNo + 1}.png`, await browser.screenshot());
      console.log(`  Q${asked}. ${shown} → ${E.ANSWERS[answer]}`);
      await click(`[data-answer="${answer}"]`);
      await waitFor(`.question:not([data-q="${asked}"]), [data-guess], #scorer`);
      await sleep(20);
      continue;
    }
    if (await ev(`!!document.querySelector("[data-guess]")`)) {
      const shownKey = await ev(`document.querySelector(".goal .player").textContent + "|" + document.querySelector(".goal .score").dataset.scoreline + "|" + document.querySelector(".goal .when").textContent.split(" · ").slice(0, 2).join("|")`);
      const guessed = goalByKey.get(shownKey);
      if (guessed === undefined) throw new Error(`could not identify guessed goal: ${shownKey}`);
      console.log(`  Guess: ${shownKey.replaceAll("|", " · ")}`);
      if (guessed === secret) {
        if (shotDir) writeFileSync(`${shotDir}/guess-${gameNo + 1}.png`, await browser.screenshot());
        await click('[data-guess="yes"]');
        await waitFor(".big");
        if (shotDir) writeFileSync(`${shotDir}/won-${gameNo + 1}.png`, await browser.screenshot());
        console.log(`  Page says: ${await text(".big")}`);
        await click('[data-action="restart"]');
        break;
      }
      const kind = engine.data.goals[guessed].player === engine.data.goals[secret].player ? "same-player" : "no";
      await click(`[data-guess="${kind}"]`);
      await sleep(50);
      continue;
    }
    failures += 1;
    console.log("  Beaten.");
    await click('[data-action="restart"]');
    break;
  }
}
if (shotDir) {
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await click('[data-action="start"]');
  await waitFor(".question");
  await ev(`document.getElementById("show-thinking").click()`);
  await sleep(300);
  writeFileSync(`${shotDir}/question-mobile.png`, await browser.screenshot());
}
const errors = await ev(`window.__errors ?? []`);
browser.close();
console.log(`\n${games - failures}/${games} games solved in the browser; page errors: ${errors.length}`);
