import { launch, sleep } from "./cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:8765/";
const rounds = Number(process.argv[3] ?? 5);
const browser = await launch({ port: 9342 });
const ev = browser.evaluate;
const has = (sel) => ev(`!!document.querySelector(${JSON.stringify(sel)})`);
const click = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
const screen = () =>
  ev(`JSON.stringify({ q: document.querySelector(".question")?.textContent ?? null, goal: document.querySelector(".goal .player")?.textContent ?? null, board: document.getElementById("board").textContent.replace(/\\s+/g, " ").trim() })`);

await browser.send("Network.setCacheDisabled", { cacheDisabled: true });
await browser.goto(url);
await ev(`window.__errors = []; window.addEventListener("error", (e) => window.__errors.push(e.message)); true`);
let failures = 0;
for (let r = 1; r <= rounds; r += 1) {
  while (!(await has('[data-action="start"]'))) await sleep(50);
  await click('[data-action="start"]');
  const seen = [await screen()];
  let guesses = 0;
  while (guesses < 2) {
    if (await has("[data-guess]")) {
      guesses += 1;
      if (guesses === 2) break;
      await click('[data-guess="no"]');
    } else if (await has("[data-answer]")) await click(`[data-answer="${Math.random() < 0.5 ? 0 : 4}"]`);
    else break;
    seen.push(await screen());
  }
  let ok = true;
  for (let i = seen.length - 2; i >= 0; i -= 1) {
    await click('[data-action="undo"]');
    const now = await screen();
    if (now !== seen[i]) {
      ok = false;
      console.log(`round ${r} step ${i}\n  expected ${seen[i]}\n  got      ${now}`);
      break;
    }
  }
  const disabled = await ev(`document.querySelector('[data-action="undo"]')?.disabled ?? null`);
  if (!ok || disabled !== true) failures += 1;
  console.log(`round ${r}: ${seen.length} screens, ${guesses} guess screens, undid back to Q1 ${ok ? "exactly" : "WRONG"}, undo disabled at start: ${disabled}`);
  await click('[data-action="restart"]');
}
const errors = await ev(`JSON.stringify(window.__errors)`);
console.log(`page errors: ${errors}`);
await browser.close();
process.exit(failures ? 1 : 0);
