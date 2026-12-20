import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Repository } from "../server/repository.js";
import { appFor } from "../server/app.js";
const dir = await mkdtemp(join(tmpdir(), "coco-workspaces-"));
const repo = await new Repository(dir).open();
repo.private.key = "fixture-key-only";
const calls = [],
  errors = [];
const server = appFor(repo, {
  provider: async ({ emit, context, signal }) => {
    calls.push(context);
    const prompt = context.opts.text;
    if (prompt === "Simulate busy model")
      throw Object.assign(new Error("test"), { status: 503 });
    if (prompt === "Slow response")
      await new Promise((resolve) => {
        signal.addEventListener("abort", resolve, { once: true });
        setTimeout(resolve, 3000).unref();
      });
    emit({ delta: context.replies ? "Three options" : "Received" });
    return { input: 1, output: 1 };
  },
}).listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({
  channel: process.env.BROWSER || "chrome",
  args: ["--use-fake-device-for-media-stream"],
});
const page = await browser.newPage({
  viewport: { width: 974, height: 734 },
  reducedMotion: "reduce",
  permissions: ["microphone"],
});
page.setDefaultTimeout(6500);
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message);
});
page.on("dialog", (dialog) => dialog.dismiss());
const loc = (s) => page.locator(s);
const act = (name, scope = "") =>
  loc(scope + ' [data-act="' + name + '"]')
    .first()
    .click();
const go = (name) => act("go:" + name, "#sidebar");
const edit = async (fields) => {
  for (const [k, val] of Object.entries(fields)) {
    const el = loc("dialog [name=" + k + "]");
    if (typeof val === "boolean") await el.setChecked(val);
    else if (await el.evaluate((e) => e.tagName === "SELECT"))
      await el.selectOption(val);
    else await el.fill(val);
  }
};
const save = async (fields = {}) => {
  await edit(fields);
  await loc("dialog footer .primary").click();
  await page.waitForFunction(
    () =>
      !document.querySelector("dialog").open ||
      document.querySelector("dialog .error")?.textContent,
  );
  if (await loc("dialog").isVisible())
    throw Error(await loc("dialog .error").innerText());
};
const send = async (text, expected = ".answer .body") => {
  await page.fill("#prompt", text);
  await page.press("#prompt", "Enter");
  await loc(expected).last().waitFor();
  await page.waitForSelector("[data-act=send]");
};
const row = (title) => loc(".item .details").filter({ hasText: title }).first();
const open = async (kind, fields) => {
  await act("edit:" + kind);
  await save(fields);
  await row(fields.title).waitFor();
};
const discard = async () => {
  await loc("dialog .danger").click();
  await act("confirm");
  await loc("dialog").waitFor({ state: "hidden" });
};
const test = async (label, fn) => {
  await page.reload();
  await page.waitForSelector("#prompt");
  try {
    await fn();
    console.log("PASS", label);
  } catch (err) {
    errors.push(label + " " + err.message);
    console.error(label, err.message.slice(0, 600));
    await page.screenshot({ path: ".test-screens/sidebar-" + label + ".png" });
  }
};
try {
  await mkdir(".test-screens", { recursive: true });
  await page.goto("http://127.0.0.1:" + server.address().port);
  await test("voice", async () => {
    await go("Voice Mode");
    await page.screenshot({ path: ".test-screens/voice-fixed.png" });
    await send("hiw are you");
    await go("Projects");
    await loc("h1").filter({ hasText: "Projects" }).waitFor();
  });
  await test("voice-recovery", async () => {
    await go("Voice Mode");
    await send("Simulate busy model", ".notice.error");
    assert.equal(await page.inputValue("#prompt"), "Simulate busy model");
    await send("Retry reply");
    await act("silence");
    await go("Tasks");
    await act("new");
    await page.fill("#prompt", "Slow response");
    await act("send");
    await loc("[data-act=stop]").waitFor();
    await act("sidebar", "#sidebar");
    await loc(".collapsed").waitFor();
    await act("sidebar", "#bar");
    await go("Memory Vault");
    await loc("h1").filter({ hasText: "Memory Vault" }).waitFor();
    await go("Overview");
    await send("New message");
  });
  await test("voice-recording", async () => {
    await go("Voice Mode");
    await act("record");
    await act("confirm");
    await loc(".voice-status").filter({ hasText: "Recording" }).waitFor();
    await page.waitForTimeout(650);
    await act("record");
    await page.waitForFunction(
      () => document.querySelector("#files audio")?.duration > 0,
    );
    await act("send");
    await loc(".answer .body").waitFor();
    assert.equal(calls.at(-1).opts.files[0].mime, "audio/wav");
    assert.ok(calls.at(-1).opts.files[0].data.length > 200);
  });
  await test("chats", async () => {
    await act("new");
    await send("Remember that I like jazz");
    await go("Conversations");
    await loc('#results [data-act^="threadOptions:"]').first().click();
    await save({ title: "Jazz thread", pinned: true, archived: true });
    await loc("[data-key=filter]").selectOption("Archived");
    await row("Jazz thread").click();
    await act("branch:1");
    await send("Musicians");
    await go("Memory Vault");
    await loc("#results .details").first().click();
    await save({ approved: true });
    await loc("details summary").click();
    await loc("details p").filter({ hasText: "jazz" }).waitFor();
  });
  await test("project", async () => {
    await go("Projects");
    await open("projects", {
      title: "Alpha",
      notes: "internal notes",
      phase: "Beta",
      due: "2028-12-21T10:15",
    });
    await row("Alpha").click();
    await open("tasks", {
      title: "Launch",
      kind: "Milestone",
      due: "2028-12-20T10:00",
    });
    await open("knowledge", { title: "Project notes", content: "Planning" });
    await open("memories", {
      title: "Color",
      content: "Green",
      approved: true,
    });
    await act("summary");
    await loc(".answer .body").waitFor();
    assert.equal(calls.at(-1).data.project.name, "Alpha");
    assert.equal(calls.at(-1).data.tasks[0][0], "Launch");
  });
  await test("tasks", async () => {
    await go("Tasks");
    await act("reminder");
    assert.equal(await loc("dialog [name=kind]").inputValue(), "Reminder");
    assert.equal(
      await loc("dialog [name=due]").evaluate((e) => e.required),
      true,
    );
    await save({
      title: "Pay rent",
      due: "2028-05-15T09:00",
      repeat: "Monthly",
    });
    await row("Pay rent").waitFor();
    await go("Daily Intelligence");
    await row("Pay rent").click();
    await save({ priority: "High" });
    await act("review");
    await save({ lessons: "schedule earlier" });
    await loc('#screen [data-act^="edit:reviews:"]').first().click();
    assert.equal(
      await loc("dialog [name=lessons]").inputValue(),
      "schedule earlier",
    );
    await act("close", "dialog");
    await go("Tasks");
    await loc('[data-act^="done:"]').first().click();
    await page.waitForFunction(() =>
      document.querySelector("#results")?.textContent.includes("2028-06-15"),
    );
    await loc("[data-key=filter]").selectOption("Completed");
    await row("Pay rent").click();
    await discard();
    await act("calendar");
    await loc(".calendar button").first().click();
    await loc('dialog [data-act^="addDay:"]').click();
    await save({ title: "Calendar entry" });
    await loc(".calendar .soft").first().click();
    await loc('dialog [data-act^="done:"]').click();
    await loc("dialog .done").first().waitFor();
  });
  await test("reminders", async () => {
    await go("Tasks");
    await act("dailySettings");
    await loc("[name=notifications]").check();
    await loc("#editor footer .primary").click();
    await loc("#toast").filter({ hasText: "Reminder alerts" }).waitFor();
    assert.equal(repo.owner.settings.notifications, true);
    await go("Tasks");
    await act("reminder");
    await save({ title: "Local alert", due: "2028-01-20T11:15" });
    await row("Local alert").waitFor();
  });
  await test("library", async () => {
    await go("Knowledge Base");
    const picker = page.waitForEvent("filechooser");
    await act("upload");
    await (
      await picker
    ).setFiles({
      name: "project.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("Sample note"),
    });
    await save({ folder: "Files" });
    await loc("[data-key=query]").fill("Sample");
    await row("project.md").click();
    await save({ title: "Revised" });
    await row("Revised").click();
    await discard();
  });
  await test("communication", async () => {
    await go("Communication");
    await open("contacts", { title: "Test friend", relationship: "Friend" });
    await loc("[name=contact]").selectOption({ label: "Test friend" });
    await page.fill("[name=incoming]", "Are you free?");
    await loc("#editor footer .primary").click();
    await loc(".answer .body").waitFor();
    assert.equal(calls.at(-1).data.contact.title, "Test friend");
    assert.ok(calls.at(-1).replies);
    await go("Communication");
    assert.equal(
      await loc("[name=contact] option:checked").innerText(),
      "Test friend",
    );
    await go("Conversations");
    await row("Draft three distinct").click();
    await act("refine:Shorter");
    await act("send");
    await loc("#turn3").waitFor();
    assert.equal(calls.at(-1).data.contact.title, "Test friend");
  });
  await test("settings", async () => {
    await go("Personal Profile");
    await page.fill("[name=profession]", "Teacher");
    await loc("[name=shareprofession]").check();
    await loc("#editor footer .primary").click();
    await loc("#toast").filter({ hasText: "Profile saved" }).waitFor();
    await go("Settings");
    await act("tab:Personality");
    await act("edit:personas");
    await save({ title: "Focused", instructions: "Stay on topic" });
    await loc("[name=mode]").selectOption({ label: "Focused" });
    await loc("#editor footer .primary").click();
    await loc("#toast").filter({ hasText: "Settings saved" }).waitFor();
    await page.reload();
    await send("What is my profession?");
    assert.match(calls.at(-1).system, /Stay on topic/);
    assert.equal(calls.at(-1).data.profile.profession, "Teacher");
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
