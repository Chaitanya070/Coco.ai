import test from "node:test";
import assert from "node:assert/strict";
import { state, uid } from "../server/schema.js";
import { save, remove } from "../server/records.js";
import { buildContext } from "../server/context.js";
import { registry } from "../server/tools.js";
import { daily } from "../server/daily.js";
import { suggest, words, rank, reviewIndex, issues } from "../server/memory.js";
import { generate } from "../server/gemini.js";

const fresh = () => state.parse({});
const ask = (db, text, history = []) =>
  buildContext(db, { text, files: [], memory: true, project: "" }, history);
const mem = (db, title, extra = {}) =>
  save(db, "memories", { title, content: title, approved: true, ...extra });
test("memory and tool retrieval share a cap and knowledge returns the match", () => {
  const d = fresh();
  d.settings.limit = 1;
  d.settings.knowledge = true;
  mem(d, "Alpha");
  mem(d, "Bravo");
  save(d, "knowledge", {
    title: "Page",
    content: "noise ".repeat(500) + "needle",
  });
  const ctx = ask(d, "alpha");
  const tools = registry(d, ctx, null, () => {});
  assert.deepEqual(
    tools.execute({ name: "search_memories", args: { query: "bravo" } }),
    [],
  );
  assert.equal(ctx.trace.memories.length, 1);
  assert.match(
    tools.execute({
      name: "search_knowledge",
      args: { query: "needle" },
    })[0][1],
    /needle/,
  );
  assert.equal(ctx.data.documents.length, 0);
});
test("correction, moving a source and contact scope invalidate historical answers", () => {
  const d = fresh();
  d.settings.knowledge = true;
  const a = mem(d, "Tea", { content: "Green" });
  const b = save(d, "knowledge", { title: "Note", content: "green" });
  const ctx = ask(d, "green");
  const past = [
    { role: "user", text: "Earlier question" },
    { role: "model", text: "Outdated answer", trace: ctx.trace },
  ];
  const reused = () =>
    JSON.stringify(ask(d, "Tea", past).contents).includes("Outdated answer");
  assert.equal(reused(), true);
  save(d, "memories", { id: a.id, content: "Black" });
  assert.equal(reused(), false);
  past[1].trace = ask(d, "green").trace;
  const project = save(d, "projects", { title: "Second" });
  save(d, "knowledge", { id: b.id, project: project.id });
  assert.equal(reused(), false);
  past[1].trace = ask(d, "Tea").trace;
  const contact = save(d, "contacts", { title: "Friend" });
  save(d, "memories", { id: a.id, contact: contact.id });
  assert.equal(reused(), false);
});
test("multilingual searches, explicit suggestions, expiry and conflict index", () => {
  const d = fresh();
  assert.ok(words("मुझे चाय पसंद है").has("चाय"));
  d.settings.proactive = false;
  const contact = uid();
  suggest(
    d,
    "Remember that I like music",
    { id: uid(), project: "", contact },
    { id: uid() },
  );
  assert.equal(d.memories[0].contact, contact);
  assert.equal(d.memories[0].approved, false);
  mem(d, "Tomorrow", { category: "Temporary context" });
  assert.equal(
    rank(d, "Tomorrow", { now: Date.now() + 365 * 86400000 }).length,
    0,
  );
  const tags = ["key:beverage"];
  mem(d, "Tea", { tags, content: "Green" });
  mem(d, "Tea", { tags, content: "Black" });
  assert.deepEqual(
    rank(d, "Tea").map((x) => x.item.content),
    ["Black"],
  );
  const indexed = reviewIndex(d.memories);
  for (const row of d.memories)
    assert.deepEqual(indexed(row), issues(d.memories, row));
});
test("recurrence survives February, reopening and deleting a successor", () => {
  const d = fresh();
  const t = save(d, "tasks", {
    title: "Repeat",
    due: "2099-01-31T12:00",
    repeat: "Monthly",
  });
  const done = (task, value = true) =>
    save(d, "tasks", { id: task.id, done: value });
  done(t);
  done(t, false);
  assert.equal(d.tasks.length, 1);
  done(t);
  remove(d, "tasks", t.next);
  assert.equal(t.next, "");
  done(t, false);
  done(t);
  assert.equal(d.tasks[1].due, "2099-02-28T12:00");
  done(d.tasks[1]);
  assert.equal(d.tasks[2].due, "2099-03-31T12:00");
  assert.equal(d.tasks.filter((x) => !x.done).length, 1);
});
test("ranking and review capacity agree for a large backlog", () => {
  const d = fresh(),
    p = save(d, "projects", { title: "Paused", status: "Paused" });
  save(d, "tasks", { title: "Paused goal", due: "2020-02-02", project: p.id });
  save(d, "tasks", {
    title: "Urgent",
    due: "2022-02-02",
    kind: "Reminder",
    priority: "High",
  });
  for (let i = 0; i < 50; i++)
    save(d, "tasks", { title: "Task " + i + "x".repeat(90) });
  const plan = daily(d);
  assert.equal(plan.groups.Reminders.length, 1);
  assert.equal(plan.groups.Priorities[0].title, "Urgent");
  const first = registry(d, ask(d, "Tasks"), null, () => {}).execute({
    name: "list_tasks",
    args: {},
  })[0];
  assert.equal(first[0], "Urgent");
  const incomplete = plan.pending.map((t) => t.title).join("\n");
  assert.ok(incomplete.length > 4000);
  assert.equal(
    save(d, "reviews", { date: plan.date, incomplete }).incomplete,
    incomplete,
  );
});
test("truncated SDK replies never finalize as successful", async (t) => {
  let stream = false;
  t.mock.method(globalThis, "fetch", async () => {
    const payload = {
      candidates: [
        {
          finishReason: "MAX_TOKENS",
          content: { role: "model", parts: [{ text: "Incomplete" }] },
        },
      ],
    };
    return stream
      ? new Response("data: " + JSON.stringify(payload) + "\n\n", {
          headers: { "Content-Type": "text/event-stream" },
        })
      : Response.json(payload);
  });
  for (const value of [false, true]) {
    stream = value;
    const d = fresh(),
      context = ask(d, "Question");
    d.settings.stream = stream;
    await assert.rejects(
      generate({
        apiKey: "test-fixture",
        context,
        settings: d.settings,
        tools: registry(d, context, null, () => {}),
        emit: () => {},
        signal: AbortSignal.timeout(8000),
      }),
      /truncated/,
    );
  }
});
test("project context records budget omissions and task IDs", () => {
  const d = fresh();
  d.settings.budget = 2048;
  const p = save(d, "projects", {
    title: "Large",
    instructions: "a".repeat(4000),
    notes: "b".repeat(4000),
  });
  const t = save(d, "tasks", { title: "Next", project: p.id });
  const request = {
    text: "Question".repeat(120),
    project: p.id,
    files: [],
    memory: true,
  };
  const trace = buildContext(d, request).trace;
  assert.ok(trace.omitted.includes("Project notes"));
  d.settings.budget = 10000;
  assert.deepEqual(buildContext(d, request).trace.tasks, [t.id]);
});
