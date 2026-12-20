import { chromium } from "playwright";
import { Repository } from "../server/repository.js";
import { appFor } from "../server/app.js";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import assert from "node:assert/strict";
const dir = await mkdtemp(join(tmpdir(), "coco-test-"));
const repo = await new Repository(dir).open();
repo.private.key = process.env.MOBILE ? "browser-test-key-only" : "";
const server = appFor(repo, {
  listModels: async () => ["gemini-3.1-flash-lite", "gemini-2.5-flash-lite"],
  provider: async ({ emit, context }) => {
    emit({ delta: "**Hello** " });
    await new Promise((r) => setTimeout(r, 100));
    emit({
      delta:
        "owner <img src=x onerror=alert(1)>\n\n\u0060\u0060\u0060js\nlet x=1;\n\u0060\u0060\u0060",
    });
    return { input: 10, output: 4 };
  },
}).listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER || "chrome" });
  const url = "http://127.0.0.1:" + server.address().port;
  const errors = [];
  await mkdir(".test-screens", { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [820, 1024],
    [390, 844],
  ]) {
    if (process.env.MOBILE && width !== 390) continue;
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: width < 900,
      hasTouch: width < 900,
      reducedMotion: width === 820 ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("423 (Locked)"))
        console.log(msg.text().slice(0, 400), msg.location());
    });
    const act = (name) =>
      page
        .locator('[data-act="' + name + '"]')
        .first()
        .click();
    const shot = (name) =>
      page.screenshot({ path: ".test-screens/" + name + ".png" });
    const visit = async (name) => {
      if (width < 900) await page.locator('#bar [data-act="sidebar"]').click();
      await act("go:" + name);
    };
    await page.goto(url);
    await page.waitForTimeout(450);
    await shot(width);
    await page.waitForSelector("#prompt");
    assert(
      await page.evaluate(
        () =>
          document.querySelector("#screen").scrollWidth <=
          document.querySelector("#screen").clientWidth + 1,
      ),
    );
    if (process.env.PREVIEW) {
      await page.close();
      continue;
    }
    if (width === 820)
      assert.equal(
        await page
          .locator(".home")
          .evaluate((el) => getComputedStyle(el).animationName),
        "none",
      );
    await page.keyboard.press("Control+k");
    await page.fill("#command", "Memory Vault");
    await page.keyboard.press("Enter");
    await act("edit:memories");
    await page.fill("dialog [name=title]", "Format " + width);
    await page.fill("dialog [name=content]", "Prefer bullet lists " + width);
    await page.check("dialog [name=approved]");
    await page.locator("dialog footer .primary").click();
    await page
      .getByText("Format " + width, { exact: true })
      .first()
      .waitFor();
    await page.waitForTimeout(240);
    await shot("memory" + width);
    await visit("Overview");
    await page.fill("#prompt", "Recommend a format");
    if (width === 390) {
      await page.setViewportSize({ width, height: 425 });
      await page.waitForFunction(
        () =>
          document.body.clientHeight === 425 &&
          document.querySelector(".send").getBoundingClientRect().bottom <= 425,
      );
      const box = await page.locator(".send").boundingBox();
      await shot("keyboard");
      console.log(
        "Composer bounds",
        box,
        await page.evaluate(() => [
          innerHeight,
          visualViewport.height,
          document.body.clientHeight,
        ]),
      );
      assert(box.y + box.height <= 425);
    }
    await act("send");
    if (width === 1440 && !process.env.GEMINI_API_KEY) {
      await page.fill("dialog [name=key]", "test-fixture-key-for-browser");
      await page.locator("dialog footer .primary").click();
      await page.waitForSelector("dialog", { state: "hidden" });
      await act("send");
    }
    await page.waitForSelector(".answer .body strong").catch(async (err) => {
      await shot("failed");
      throw err;
    });
    assert.equal(await page.locator(".answer .body img").count(), 0);
    if (width === 390) await page.setViewportSize({ width, height });
    await act("trace:1");
    await page.waitForSelector("#inspector section");
    await page.locator("#inspector [data-act=inspect]").click();
    await visit("Tasks");
    await act("edit:tasks");
    await page.fill("dialog [name=title]", "Plan " + width);
    await page.locator("dialog footer .primary").click();
    await page
      .getByText("Plan " + width, { exact: true })
      .first()
      .waitFor();
    await visit("Daily Intelligence");
    await act("review");
    await page.locator("dialog [data-act=close]").click();
    for (const p of [
      "Projects",
      "Knowledge Base",
      "Communication",
      "Voice Mode",
      "Conversations",
      "Personal Profile",
      "Settings",
    ]) {
      await visit(p);
      await page.waitForTimeout(100);
      assert(
        await page.evaluate(
          () =>
            document.querySelector("#screen").scrollWidth <=
            document.querySelector("#screen").clientWidth + 1,
        ),
        p + " overflow " + width,
      );
    }
    await act("tab:Appearance");
    await page.selectOption("[name=theme]", "Dark");
    await page.locator("#editor footer .primary").click();
    await page.waitForTimeout(250);
    await page.reload();
    await page.waitForSelector("#prompt");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "Dark");
    if (width === 1440) {
      await visit("Settings");
      await act("tab:AI connection");
      await page.fill("[name=model]", "gemini-2.5-flash-lite");
      await page.fill("[name=apiKey]", "settings-key-fixture-only");
      await act("testKey");
      await page
        .locator(".keyResult")
        .filter({ hasText: "gemini-2.5-flash-lite replied" })
        .waitFor();
      assert.equal(
        await page.inputValue("[name=model]"),
        "gemini-2.5-flash-lite",
      );
      await page.fill("[name=apiKey]", "changed-key-fixture-only");
      await page.locator("#editor footer .primary").click();
      await page.waitForFunction(
        () => document.querySelector("[name=apiKey]")?.value === "",
      );
      await page.waitForTimeout(200);
      assert.equal(repo.private.key, "changed-key-fixture-only");
      assert.equal(repo.owner.settings.model, "gemini-2.5-flash-lite");
      await act("tab:General");
      await act("wizard:0");
      for (let step = 1; step <= 5; step++) {
        await page
          .locator("dialog h2")
          .filter({ hasText: step + " / 5" })
          .waitFor();
        await page.locator("dialog footer .primary").click();
      }
      await page.waitForSelector("#prompt");
      assert.equal(repo.owner.settings.setup, true);
      await visit("Settings");
      await act("tab:Privacy");
      await act("setLock");
      for (const k of ["password", "repeat"])
        await page.fill("dialog [name=" + k + "]", "test word phrase");
      await page.locator("dialog footer .primary").click();
      await act("lock");
      await page.waitForSelector(".unlock");
      await page.fill(".unlock [name=password]", "test word phrase");
      await page.locator(".unlock .primary").click();
      await page.waitForSelector("#prompt");
      await repo.update((d) => {
        d.lock = "";
      }, "private");
    }
    await repo.update((d) => {
      d.settings.theme = "AMOLED";
    });
    await page.close();
    console.log("Passed", width);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
