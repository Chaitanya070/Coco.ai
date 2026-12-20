import { z } from "zod";
import { check, uid, records, thread, modes } from "./schema.js";
import { validateMemory } from "./memory.js";
import { DateTime } from "luxon";
import { complete } from "./daily.js";

export function save(db, kind, body) {
  check(Object.hasOwn(records, kind) || kind === "threads");
  const { id, replace = [], expected, proposalId, ...changes } = body;
  const list = db[kind],
    old = id && list.find((i) => i.id === id),
    now = new Date().toISOString();
  check(!id || old, "Record missing", 404);
  check(
    !expected || old?.updated === expected,
    "This record changed. Reopen it before saving.",
    409,
  );
  if (proposalId) {
    check(kind === "tasks" && !id);
    const answer = db.threads
      .flatMap((t) => t.turns)
      .find((t) =>
        t.proposals?.some(
          (p) => p.id === proposalId && Date.parse(p.expires) > Date.now(),
        ),
      );
    check(answer, "Proposal expired or already handled.", 409);
    answer.proposals = answer.proposals.filter((p) => p.id !== proposalId);
  }
  if (kind === "threads") {
    check(old);
    Object.assign(
      old,
      thread
        .pick({ title: true, archived: true, pinned: true, memory: true })
        .partial()
        .strict()
        .parse(changes),
    );
    old.updated = new Date(
      Math.max(Date.now(), Date.parse(old.updated) + 1),
    ).toISOString();
    return old;
  }
  const item = records[kind].parse({
    ...old,
    ...changes,
    id: id || uid(),
    created: old?.created || now,
    updated: old
      ? new Date(
          Math.max(Date.now(), Date.parse(old.updated) + 1),
        ).toISOString()
      : now,
  });
  if (item.project)
    check(
      db.projects.some((p) => p.id === item.project),
      "Select an existing project",
    );
  if (item.contact)
    check(
      db.contacts.some((c) => c.id === item.contact),
      "Select an existing contact",
    );
  if (kind === "memories") {
    if (old) {
      for (const k of ["origin", "source", "sourceTurn", "origins", "accessed"])
        item[k] = old[k];
    } else {
      item.origin = "Owner";
      item.origins = [];
      item.source = "";
      item.sourceTurn = "";
      delete item.accessed;
    }
    if (
      item.category === "Temporary context" &&
      !item.expires &&
      !db.settings.memoryDays
    )
      item.expires = DateTime.now()
        .setZone(db.settings.zone)
        .plus({ days: 1 })
        .toISODate();
    validateMemory(db, item, z.array(z.uuid()).parse(replace));
  }
  if (kind === "tasks") {
    item.next = old?.next || "";
    item.occurrence = old?.occurrence || "";
    item.anchor = old?.due === item.due ? old?.anchor : undefined;
    item.completed = old?.completed;
    complete(db, item, old, now);
  }
  if (kind === "contacts" && old && old.id === db.settings.contact)
    db.configRevision = uid();
  if (kind === "personas")
    check(
      !Object.hasOwn(modes, item.title) &&
        !list.some((p) => p.title === item.title && p.id !== id),
      "Choose a unique persona name",
    );
  if (kind === "reviews")
    check(
      !list.some((p) => p.date === item.date && p.id !== id),
      "A review already exists",
    );
  if (old) Object.assign(old, item);
  else db[kind].unshift(item);
  return item;
}
export function remove(db, kind, id) {
  check(Object.hasOwn(records, kind) || kind === "threads");
  check(
    db[kind].some((i) => i.id === id),
    "Record missing",
    404,
  );
  if (kind === "tasks")
    for (const t of db.tasks) {
      if (t.next === id) t.next = "";
      if (t.occurrence === id) t.occurrence = "";
    }
  if (kind === "projects")
    for (const key of ["tasks", "memories", "threads", "knowledge"])
      db[key] = db[key].filter((i) => i.project !== id);
  if (kind === "contacts") {
    db.memories = db.memories.filter((i) => i.contact !== id);
    for (const thread of db.threads)
      if (thread.contact === id) thread.contact = "";
    if (db.settings.contact === id) db.settings.contact = "";
  }
  if (kind === "personas" && db.settings.mode === id)
    db.settings.mode = "Adaptive";
  db[kind] = db[kind].filter((i) => i.id !== id);
  if (kind === "projects")
    for (const task of db.tasks)
      if (task.next && !db.tasks.some((t) => t.id === task.next))
        task.next = "";
}
