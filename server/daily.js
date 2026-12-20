import { DateTime } from "luxon";
import { uid, check } from "./schema.js";
export const localTime = (due, zone) =>
  DateTime.fromISO(due, { zone }).plus(
    due.length === 10 ? { hours: 23, minutes: 59 } : {},
  );
export function complete(db, item, old, now) {
  if (item.done && !old?.done) {
    item.completed = now;
    if (item.repeat !== "None" && !item.next) {
      const zone = db.settings.zone,
        unit = { Daily: "days", Weekly: "weeks", Monthly: "months" }[
          item.repeat
        ];
      let due = localTime(item.due, zone);
      item.anchor ??= due.day;
      const today = DateTime.fromISO(now, { zone });
      due = due.plus({
        [unit]: Math.max(1, Math.floor(today.diff(due, unit)[unit])),
      });
      if (due <= today) due = due.plus({ [unit]: 1 });
      if (unit === "months")
        due = due.set({ day: Math.min(item.anchor, due.daysInMonth) });
      item.next = uid();
      db.tasks.push({
        ...item,
        id: item.next,
        occurrence: item.id,
        created: now,
        updated: now,
        done: false,
        completed: undefined,
        next: "",
        due: due.toFormat(
          item.due.length === 10 ? "yyyy-MM-dd" : "yyyy-MM-dd'T'HH:mm",
        ),
      });
    }
  } else if (!item.done) {
    item.completed = undefined;
    if (old?.done && item.next) {
      const next = db.tasks.find((t) => t.id === item.next);
      check(
        !next || (!next.done && next.created === next.updated),
        "The next occurrence was changed. Resolve it before reopening this task.",
        409,
      );
      if (next) db.tasks = db.tasks.filter((t) => t !== next);
      item.next = "";
    }
  }
}
export function prioritized(db, items, ms = Date.now()) {
  const end = +DateTime.fromMillis(ms, { zone: db.settings.zone }).endOf("day");
  const due = (t) => (t.due ? +localTime(t.due, db.settings.zone) : Infinity);
  const score = (t) =>
    (due(t) < ms ? 100 : due(t) <= end ? 50 : 0) +
    ({ High: 30, Normal: 10, Low: 0 }[t.priority] || 0);
  const active = new Set(
    db.projects.filter((p) => p.status === "Active").map((p) => p.id),
  );
  return items
    .filter((t) => !t.done && (!t.project || active.has(t.project)))
    .sort((a, b) => score(b) - score(a) || due(a) - due(b));
}
export function daily(db, ms = Date.now()) {
  const s = db.settings,
    now = DateTime.fromMillis(ms, { zone: s.zone }),
    date = now.toISODate(),
    enabled = (k) => s.brief.includes(k);
  const pending = db.tasks.filter((t) => !t.done),
    active = db.projects.filter((p) => p.status === "Active");
  const due = (t) => (t.due ? +localTime(t.due, s.zone) : Infinity);
  const tasks = pending.slice().sort((a, b) => due(a) - due(b));
  const deadlines = [...pending, ...active]
    .filter((i) => i.due)
    .sort((a, b) => due(a) - due(b));
  const planned = prioritized(db, pending, ms);
  const groups = new Map();
  for (const i of [...planned, ...active].filter((t) => t.due))
    if (i.due.length > 10) groups.set(i.due, [...(groups.get(i.due) || []), i]);
  const conflicts =
    s.proactive && enabled("Conflicts")
      ? [
          ...Array.from(groups.values())
            .filter((g) => g.length > 1)
            .map(
              (g) =>
                "Same time · " +
                g[0].due.replace("T", " ") +
                " · " +
                g.map((t) => t.title).join(" / "),
            ),
          ...planned
            .filter(
              (i) =>
                i.kind === "Milestone" &&
                ms - Date.parse(i.updated) >= s.neglect * 86400000,
            )
            .map((i) => "No update for " + s.neglect + "+ days · " + i.title),
        ]
      : [];
  return {
    date,
    now: now.toISO(),
    completed: db.tasks.filter(
      (t) =>
        t.done &&
        DateTime.fromISO(t.completed || t.updated, {
          zone: s.zone,
        }).toISODate() === date,
    ),
    pending: tasks,
    conflicts,
    overdue: deadlines.filter((i) => due(i) < ms).map((i) => i.id),
    groups: Object.fromEntries(
      Object.entries({
        Reminders: tasks.filter((t) => t.kind === "Reminder"),
        Projects: active,
        Tasks: tasks.filter((t) => t.kind !== "Reminder"),
        Deadlines: deadlines.filter((t) => due(t) <= +now.plus({ days: 7 })),
        Priorities: s.proactive ? planned.slice(0, 3) : [],
      }).filter(([k]) => enabled(k) && (s.proactive || k !== "Priorities")),
    ),
  };
}
