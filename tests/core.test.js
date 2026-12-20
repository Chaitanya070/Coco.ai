import test from "node:test";
import assert from "node:assert/strict";
import { state, uid } from "../server/schema.js";
import { rank, issues, suggest } from "../server/memory.js";
import { buildContext } from "../server/context.js";
import { registry } from "../server/tools.js";
import { save, remove } from "../server/records.js";
import { daily } from "../server/daily.js";
const fresh = () => state.parse({});
const mem = (db, data = {}) =>
  save(db, "memories", {
    title: "Tea preference",
    content: "Prefer green tea",
    category: "Preferences",
    tags: ["drink"],
    ...data,
  });
const opts = {
  memory: true,
  temporary: false,
  text: "What drink should I order?",
  files: [],
  project: "",
};
test("suggestion requires approval, excludes secrets and traces source", () => {
  const d = fresh(),
    th = { id: uid(), project: "" },
    turn = { id: uid() };
  for (const text of [
    "Hello",
    "Remember my password is spaceship",
    "I prefer green tea",
    "I prefer green tea",
  ])
    suggest(d, text, th, turn);
  assert.equal(d.memories.length, 1);
  const m = d.memories[0];
  assert.equal(m.source, th.id);
  assert.equal(m.sourceTurn, turn.id);
  assert.equal(rank(d, "tea").length, 0);
  save(d, "memories", { id: m.id, approved: true });
  assert.equal(rank(d, "tea")[0].id, m.id);
  assert.throws(() => mem(d, { content: "API key is 123" }));
});
test("duplicates, conflict correction, pin, sensitivity, expiry, merge, disable and deletion", () => {
  const d = fresh(),
    a = mem(d, { approved: true });
  assert.throws(
    () => mem(d, { content: "prefer GREEN tea!" }),
    /already exists/,
  );
  const m = mem(d, { content: "Prefer black tea" });
  assert.equal(issues(d.memories, m)[0].type, "Possible conflict");
  save(d, "memories", {
    id: m.id,
    replace: [a.id],
    approved: true,
    pinned: true,
  });
  assert.equal(d.memories.length, 1);
  assert.equal(rank(d, "anything")[0].id, m.id);
  for (const changes of [
    { disabled: true },
    { disabled: false, sensitive: true },
    { sensitive: false, expires: "2001-01-01" },
  ]) {
    save(d, "memories", { id: m.id, ...changes });
    assert.deepEqual(rank(d, "drink"), []);
  }
  save(d, "memories", { id: m.id, expires: "" });
  assert.match(rank(d, "drink")[0].reasons.join(","), /Tag match/);
  remove(d, "memories", m.id);
  assert.equal(rank(d, "drink").length, 0);
});
test("scope, relevance, budget, profile and relationship filtering", () => {
  const d = fresh(),
    p = save(d, "projects", { title: "Apollo" }),
    contact = save(d, "contacts", { title: "Friend" });
  mem(d, { project: p.id, approved: true });
  mem(d, { contact: contact.id, approved: true, content: "Tea at seven" });
  mem(d, { title: "Coffee", approved: true, content: "Warm coffee", tags: [] });
  d.profile.education = "Private";
  assert.deepEqual(rank(d, "drink"), []);
  assert.equal(rank(d, "drink", { contact: contact.id }).length, 1);
  const x = buildContext(d, { ...opts, project: p.id });
  assert.equal(x.trace.memories.length, 1);
  assert.ok(!JSON.stringify(x.contents).includes("Private"));
  for (const r of [{ temporary: true }, { memory: false }]) {
    const c = buildContext(d, { ...opts, project: p.id, ...r });
    assert.deepEqual(c.trace.memories, []);
    assert(
      !registry(d, c, null, () => {}).definitions.find(
        (t) => t.name === "search_memories",
      ),
    );
  }
  const history = Array.from({ length: 50 }, () => ({
    role: "user",
    text: "a".repeat(2000),
  }));
  const bounded = buildContext(d, opts, history);
  assert.ok(bounded.trace.chars <= d.settings.budget * 3);
  assert.ok(bounded.summary && bounded.trace.turns < 14);
});
test("ranking weights, recency and retrieval cap", () => {
  const d = fresh(),
    a = mem(d, { approved: true }),
    b = mem(d, { approved: true, content: "Prefer mint tea", importance: 9 });
  b.updated = "2000-01-01T00:00:00.000Z";
  d.settings.limit = 1;
  assert.equal(rank(d, "tea")[0].id, a.id);
  b.importance = 10;
  a.importance = 1;
  assert.equal(rank(d, "tea")[0].id, b.id);
});
test("tools validate inputs and propose without changing tasks", () => {
  const db = fresh(),
    events = [],
    tools = registry(db, buildContext(db, opts), null, (e) => events.push(e));
  assert.throws(() => tools.execute({ name: "unavailable" }));
  assert.throws(() =>
    tools.execute({ name: "propose_reminder", args: { title: "check" } }),
  );
  tools.execute({ name: "propose_task", args: { title: "Order tea" } });
  assert.equal(events[0].proposal.kind, "Task");
  assert.deepEqual(db.tasks, []);
});
test("timezone, overlaps, stale milestones, overdue, recurrence and opt out", () => {
  const db = fresh(),
    when = Date.parse("2026-12-19T20:00:00Z");
  const t = save(db, "tasks", {
    title: "Call",
    kind: "Reminder",
    due: "2026-12-20T09:00",
    repeat: "Daily",
  });
  save(db, "tasks", { title: "Work", due: t.due });
  const m = save(db, "tasks", {
    title: "Launch",
    due: "2026-12-18",
    kind: "Milestone",
  });
  m.updated = "2026-11-01T00:00:00Z";
  const d = daily(db, when);
  assert.equal(d.date, "2026-12-20");
  assert.equal(d.conflicts.length, 2);
  assert.deepEqual(d.overdue, [m.id]);
  assert.equal(d.groups.Priorities[0].id, m.id);
  db.settings.proactive = false;
  assert.deepEqual(daily(db, when).conflicts, []);
  assert(!daily(db, when).groups.Priorities);
  save(db, "tasks", { id: t.id, done: true });
  save(db, "tasks", { id: t.id, done: true });
  assert.equal(db.tasks.length, 4);
});
