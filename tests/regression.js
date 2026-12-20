// Synthetic records and local provider only. Run from project root after building.
import { chromium } from "playwright";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { appFor } from "../server/app.js";
import { Repository } from "../server/repository.js";
import { save } from "../server/records.js";
import { state } from "../server/schema.js";
import { DateTime } from "luxon";
import assert from "node:assert/strict";
const results = {};
const log = (id, obj) => {
  results[id] = obj;
  console.log(id, JSON.stringify(obj));
};
const dir = await mkdtemp(join(tmpdir(), "coco-ux-"));
const repo = await new Repository(dir).open();
repo.private.key = "offline-fixture-key";
const calls = [];
const app = appFor(repo, {
  listModels: async () => ["gemini-3.1-flash-lite"],
  provider: async ({ emit, context, tools }) => {
    calls.push(context);
    if (context.opts.text === "Fail")
      throw Object.assign(Error("Test"), { status: 503 });
    if (context.opts.text === "Propose")
      tools.execute({
        name: "propose_task",
        args: { title: "Review proposal" },
      });
    emit({
      delta:
        context.opts.text === "math"
          ? String.raw`Inline \(x+2\) and $$y+3$$`
          : "Fixture response",
    });
    return { input: 2, output: 2 };
  },
});
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({
  channel: process.env.BROWSER || "chrome",
});
const pg = await browser.newPage({
  viewport: { width: 974, height: 734 },
  reducedMotion: "reduce",
});
pg.setDefaultTimeout(16000);
const loc = (s) => pg.locator(s);
const act = (name, scope = "") =>
  loc(scope + ' [data-act="' + name + '"]')
    .first()
    .click();
const go = (name) => act("go:" + name, "#sidebar");
const base = "http://127.0.0.1:" + server.address().port;
const start = async () => {
  await pg.goto(base);
  await loc("#prompt").waitFor();
};
const send = async (text) => {
  await pg.fill("#prompt", text);
  await pg.press("#prompt", "Enter");
  await loc(".answer .body,.notice.error").last().waitFor();
  await loc(".composer [data-act=send]").waitFor();
};
const errors = [];
pg.on("pageerror", (err) => errors.push(err.message));
try {
  repo.owner.settings.temporary = true;
  await start();
  const temp = await loc("[data-act=temporary]").isVisible();
  await go("Communication");
  await pg.fill("[name=incoming]", "Fixture private message");
  await loc("#editor footer .primary").click();
  await loc(".answer .body").waitFor();
  log("B01", {
    defaultTemporary: temp,
    sentTemporary: calls.at(-1).opts.temporary,
    saved: repo.owner.threads.some((t) =>
      t.turns[0].text.includes("Fixture private message"),
    ),
  });
  repo.owner = fresh();
  function fresh() {
    return state.parse({});
  }
  await start();
  await pg.fill("#prompt", "Unsent idea");
  await go("Tasks");
  await go("Overview");
  log("B02", { draft: await pg.inputValue("#prompt") });
  await send("Fail");
  const before = await pg.inputValue("#prompt");
  await act("connection", ".notice");
  await go("Overview");
  log("B03", { before, after: await pg.inputValue("#prompt") });
  await send("Propose");
  const id = repo.owner.threads[0].id;
  const present = await loc('[data-act="proposal:0"]').count();
  await go("Conversations");
  await act("thread:" + id, "#results");
  log("B04", {
    before: present,
    after: await loc('[data-act="proposal:0"]').count(),
  });
  await act("new");
  await send("math");
  log("B05", {
    formulaCount: await loc(".answer .katex").count(),
    visible: (await loc(".answer .body").innerText()).slice(0, 64),
  });
  await act("new");
  await act("options");
  await loc("dialog [name=memory]").uncheck();
  await loc("dialog [name=mode]").selectOption("Study Tutor");
  await loc("dialog footer .primary").click();
  await send("Example");
  const thread = repo.owner.threads[0].id;
  await go("Conversations");
  await act("thread:" + thread, "#results");
  await act("options");
  log("B06", {
    before: calls.at(-1).opts.memory,
    after: await loc("dialog [name=memory]").isChecked(),
  });
  await act("close", "dialog");
  await act("new");
  await act("options");
  log("B07", {
    newChatMode: await pg.inputValue("dialog [name=mode]"),
    configured: repo.owner.settings.mode,
  });
  await act("close", "dialog");
  await act("new");
  await send("Draft three distinct software architectures");
  log("B08", {
    structuredReplies: calls.at(-1).replies,
    refinePresent: await loc('[data-act="refine:Shorter"]').count(),
  });
  await go("Projects");
  await act("edit:projects");
  await pg.fill("dialog [name=title]", "Unsaved");
  await pg.keyboard.press("Control+k");
  log("B09", {
    dialog: await loc("dialog h2").innerText(),
    unsavedFormStillMounted: await loc("dialog [name=title]").count(),
  });
  await act("close", "dialog");
  await go("Settings");
  await act("tab:General");
  await act("wizard:0");
  await loc("dialog footer .primary").click();
  await loc("dialog h2").filter({ hasText: "2 / 5" }).waitFor();
  await act("close", "dialog");
  await act("wizard:0");
  log("B10", { resumesAt: await loc("dialog h2").innerText() });
  await act("close", "dialog");
  await act("tab:AI connection");
  await pg.fill("[name=apiKey]", "replacement-fixture-only");
  await pg.fill("[name=model]", "bad-model");
  await loc("#editor footer .primary").click();
  await loc("#editor .error").filter({ hasText: "Invalid" }).waitFor();
  log("B11", {
    keyReplaced: repo.private.key === "replacement-fixture-only",
    modelUnchanged: repo.owner.settings.model !== "bad-model",
  });
  await act("tab:AI connection");
  await act("testKey");
  await loc(".keyResult").filter({ hasText: "Verified" }).waitFor();
  await go("Overview");
  await act("model");
  log("B12", {
    advertisedByFixture: 1,
    selectableAfterTest: await loc('dialog [data-act^="choose:"]').count(),
  });
  await act("close", "dialog");
  const p = save(repo.owner, "projects", {
    title: "Search target",
    description: "violetlighthouse",
  });
  await start();
  await go("Projects");
  await pg.fill("[data-key=query]", "violetlighthouse");
  log("B13", { descriptionMatch: await loc("#results .details").count() });
  await go("Tasks");
  await pg.fill("[data-key=query]", "other");
  await act("edit:tasks");
  await pg.fill("dialog [name=title]", "Invisible task");
  await loc("dialog footer .primary").click();
  await loc("dialog").waitFor({ state: "hidden" });
  await loc("#toast").filter({ hasText: "Saved" }).waitFor();
  log("B14", {
    saved: repo.owner.tasks.length,
    shown: await loc("#results .details").count(),
    query: await pg.inputValue("[data-key=query]"),
  });
  await go("Overview");
  await pg.setViewportSize({ width: 390, height: 844 });
  await act("sidebar", "#bar");
  await go("Settings");
  await act("tab:Privacy");
  log("B15", {
    mobileTabs: await loc(".tabs button").count(),
    privacyVisible: await loc("[data-act=backup]").isVisible(),
  });
  await pg.setViewportSize({ width: 974, height: 734 });
  repo.owner = fresh();
  const now = DateTime.now().setZone(repo.owner.settings.zone);
  const due = now.toFormat("yyyy-MM-dd'T'HH:mm");
  for (const title of ["First alert", "Second alert"])
    save(repo.owner, "tasks", { title, kind: "Reminder", due });
  repo.owner.settings.notifications = true;
  await start();
  await loc("#toast").waitFor();
  log("B16", {
    visibleAlert: await loc("#toast").textContent(),
    seen: await pg.evaluate(
      () =>
        Object.keys(localStorage).filter((x) => x.startsWith("seen-")).length,
    ),
  });
  await go("Daily Intelligence");
  await act("review");
  log("B17", {
    prefilledOpen: (await pg.inputValue("dialog [name=incomplete]")).split("\n")
      .length,
  });
  await act("close", "dialog");
  repo.owner = fresh();
  const memory = save(repo.owner, "memories", {
    title: "Dawn",
    content: "morning tea",
    approved: true,
  });
  await start();
  await send("Dawn");
  const t = repo.owner.threads[0];
  save(repo.owner, "memories", {
    id: memory.id,
    title: "Dusk",
    content: "evening tea",
  });
  repo.owner.settings.mode = "Creative Director";
  await start();
  await go("Conversations");
  await act("thread:" + t.id, "#results");
  await act("trace:1");
  log("B18", {
    actualMode: calls.at(-1).opts.mode,
    nowShowsNewMode: (await loc("#inspector").innerText()).includes(
      "Creative Director",
    ),
    nowShowsNewTitle: (await loc("#inspector").innerText()).includes("Dusk"),
  });
  await act("inspect", "#inspector");
  await go("Memory Vault");
  const exportEvent = pg.waitForEvent("download");
  await act("vault");
  await act("exportMem");
  log("B19", { exportName: (await exportEvent).suggestedFilename() });
  await act("close", "dialog");
  repo.owner.memories[0].updated = "2026-01-10T19:00:00.000Z";
  await start();
  await go("Memory Vault");
  const total = await loc("#results .details").count();
  await pg.fill("[data-key=from]", "2026-01-11");
  log("B23", {
    zone: repo.owner.settings.zone,
    total,
    shownOnLocalDay: await loc("#results .details").count(),
  });
  await act("new");
  const chooser = pg.waitForEvent("filechooser");
  await act("attach");
  await (
    await chooser
  ).setFiles({
    name: "example.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Fixture file"),
  });
  await loc("#files span").waitFor();
  await send("Explain my attachment");
  const first = calls.at(-1).opts.files.length;
  const beforeRegen = calls.length;
  await act("regen:1");
  await loc("#toast").filter({ hasText: "Reattach" }).waitFor();
  log("B24", { first, regenHeld: calls.length === beforeRegen });
  await go("Settings");
  await act("tab:Appearance");
  await loc("[name=theme]").selectOption("Light");
  await loc("[name=accent]").fill("#cf2626");
  log("B20", {
    selected: await pg.inputValue("[name=accent]"),
    applied: await pg.evaluate(() =>
      getComputedStyle(document.body).getPropertyValue("--accent").trim(),
    ),
  });
  await go("Overview");
  await pg.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await pg.reload();
  await loc("#prompt").waitFor();
  const cached = await pg.evaluate(async () => {
    const keys = await caches.keys();
    return (
      await Promise.all(
        keys.map(async (k) =>
          (await (await caches.open(k)).keys()).map(
            (r) => new URL(r.url).pathname,
          ),
        ),
      )
    ).flat();
  });
  await pg.context().setOffline(true);
  await pg.reload();
  await loc("#screen h1").waitFor();
  log("B21", {
    offline: await loc("#screen h1").innerText(),
    cachedAPI: cached.filter((x) => x.startsWith("/api/")).length,
  });
  log("B22", { uncaught: errors });
  assert.equal(Object.keys(results).length, 24);
  assert.deepEqual(results.B01, {
    defaultTemporary: true,
    sentTemporary: true,
    saved: false,
  });
  assert.equal(results.B02.draft, "Unsent idea");
  assert.equal(results.B03.after, "Fail");
  assert.equal(results.B04.after, 1);
  assert.equal(results.B05.formulaCount, 2);
  assert.equal(results.B06.after, false);
  assert.equal(results.B07.newChatMode, "Adaptive");
  assert.equal(results.B08.structuredReplies, false);
  assert.equal(results.B09.unsavedFormStillMounted, 1);
  assert.match(results.B10.resumesAt, /2 \/ 5/);
  assert.equal(results.B11.keyReplaced, false);
  assert.equal(results.B12.selectableAfterTest, 1);
  assert.equal(results.B13.descriptionMatch, 1);
  assert.equal(results.B14.shown, 1);
  assert.equal(results.B15.privacyVisible, true);
  for (const title of ["First alert", "Second alert"])
    assert.ok(results.B16.visibleAlert.includes(title));
  assert.equal(results.B17.prefilledOpen, 2);
  assert.equal(
    results.B18.nowShowsNewMode || results.B18.nowShowsNewTitle,
    false,
  );
  assert.equal(results.B19.exportName, "memories.json");
  assert.equal(results.B20.applied, results.B20.selected);
  assert.equal(results.B21.cachedAPI, 0);
  assert.deepEqual(errors, []);
  assert.equal(results.B23.shownOnLocalDay, 1);
  assert.deepEqual(results.B24, { first: 1, regenHeld: true });
} finally {
  await browser.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
