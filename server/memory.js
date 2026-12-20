import { DateTime } from "luxon";
import { check, records, secret, uid } from "./schema.js";
const normalize = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const stop = new Set(
  "you your my can the this that and about are for what how help with from have like please me is to tell".split(
    " ",
  ),
);
export const words = (s) =>
  new Set(
    normalize(s)
      .split(" ")
      .filter((w) => w.length > 1 && !stop.has(w)),
  );
export function expiry(m, s) {
  const explicit = m.expires
    ? DateTime.fromISO(m.expires, { zone: s.zone })
        .plus(m.expires.length === 10 ? { days: 1 } : {})
        .toMillis()
    : Infinity;
  return Math.min(
    explicit,
    s.memoryDays ? Date.parse(m.created) + 86400000 * s.memoryDays : Infinity,
  );
}
export function usable(m, s, now = Date.now()) {
  return (
    s.memory &&
    m.approved &&
    !m.disabled &&
    (!m.sensitive || s.sensitive) &&
    expiry(m, s) > now
  );
}
export const scoped = (item, p, cross) =>
  !item.project || item.project === p || cross;
export const matches = (query, text) =>
  [...words(text)].filter((w) => query.has(w));
// Shared key tags designate one current fact per contact and project.
export function superseded(db, item) {
  const keys = item.tags.filter((k) => k.startsWith("key:"));
  return (
    keys.length > 0 &&
    db.memories.some(
      (m) =>
        m.id !== item.id &&
        m.approved &&
        m.project === item.project &&
        m.contact === item.contact &&
        m.category === item.category &&
        keys.some((k) => m.tags.includes(k)) &&
        (m.updated > item.updated ||
          (m.updated === item.updated &&
            db.memories.indexOf(m) < db.memories.indexOf(item))),
    )
  );
}
export function rank(
  db,
  text,
  {
    project = "",
    contact = "",
    memory = true,
    temporary = false,
    cross = db.settings.cross,
    now = Date.now(),
  } = {},
) {
  const s = db.settings,
    q = words(text);
  if (temporary || !memory || !s.memory) return [];
  const results = [];
  for (const m of db.memories) {
    if (
      !usable(m, s, now) ||
      superseded(db, m) ||
      !scoped(m, project, cross) ||
      (m.contact && m.contact !== contact)
    )
      continue;
    const hits = matches(q, m.title + " " + m.content + " " + m.category),
      tags = matches(q, m.tags.join(" ")),
      same = project && project === m.project,
      person = contact && contact === m.contact;
    if (!hits.length && !tags.length && !same && !person && !m.pinned) continue;
    const recent = Math.round(
      5 * Math.exp(-Math.max(0, now - Date.parse(m.updated)) / 2592000000),
    );
    const score =
      hits.length * 5 +
      tags.length * 8 +
      m.importance +
      recent +
      (same ? 18 : 0) +
      (person ? 16 : 0) +
      (m.pinned ? 8 : 0);
    results.push({
      id: m.id,
      score,
      reasons: [
        hits.length && "Keyword match × " + hits.length,
        tags.length && "Tag match × " + tags.length,
        same && "Active project",
        person && "Selected contact",
        m.pinned && "Pinned",
        "Importance " + m.importance,
        "Recency +" + recent,
      ].filter(Boolean),
      item: m,
    });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, s.limit);
}
export function reviewIndex(list) {
  const groups = new Map();
  const keys = (m) =>
    [
      "text:" + normalize(m.content),
      "title:" + normalize(m.title),
      ...m.tags.filter((t) => t.startsWith("key:")).map((t) => m.category + t),
    ].map((k) => m.project + "|" + m.contact + "|" + k);
  for (const m of list)
    for (const k of keys(m)) {
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(m);
    }
  return (m) => issues([...new Set(keys(m).flatMap((k) => groups.get(k)))], m);
}
export function issues(list, item) {
  const body = normalize(item.content),
    key = normalize(item.title);
  return list.flatMap((m) => {
    if (
      m.id === item.id ||
      m.project !== item.project ||
      m.contact !== item.contact
    )
      return [];
    const duplicate = normalize(m.content) === body;
    const conflict =
      key === normalize(m.title) ||
      (m.category === item.category &&
        item.tags.some((t) => t.startsWith("key:") && m.tags.includes(t)));
    return duplicate || conflict
      ? [{ id: m.id, type: duplicate ? "Duplicate" : "Possible conflict" }]
      : [];
  });
}
export function suggest(db, text, thread, turn) {
  if (
    (!db.settings.proactive && !/^(remember\b|याद रख|लक्षात ठेव)/iu.test(text)) ||
    !db.settings.memory ||
    !db.settings.suggest ||
    secret(text) ||
    text.length > 900 ||
    /\b(medical|diagnosis|bank|salary|ssn|credit card|private|confidential)\b/i.test(
      text,
    )
  )
    return;
  const match = text.match(
    /^(याद रखो|लक्षात ठेवा|मुझे|मला|remember(?: that)?|my [\w ]{1,32}? is|i prefer|i like|i decided|i met|i finished|my goal is)[:, ]+(.+)/i,
  );
  if (!match) return;
  const category = /prefer|like|मुझे|मला/i.test(match[1])
    ? "Preferences"
    : /decided/i.test(match[1])
      ? "Decisions"
      : /met|finished/i.test(match[1])
        ? "Experiences"
        : /goal/i.test(match[1])
          ? "Goals"
          : "Important facts";
  const now = new Date().toISOString();
  const m = records.memories.parse({
    id: uid(),
    title: /^my /i.test(match[1]) ? match[1].slice(0, -3) : text.slice(0, 50),
    category,
    content: text,
    origin: "Suggestion",
    source: thread.id,
    sourceTurn: turn.id,
    project: thread.project,
    contact: thread.contact || "",
    created: now,
    updated: now,
    confidence: 70,
  });
  if (!issues(db.memories, m).some((i) => i.type === "Duplicate"))
    db.memories.push(m);
}
export function validateMemory(db, m, replace = []) {
  const related = issues(db.memories, m);
  check(
    !related.some((i) => i.type === "Duplicate" && !replace.includes(i.id)),
    "This memory already exists. Review or merge it in the vault.",
    409,
  );
  for (const id of replace) {
    const old = db.memories.find((i) => i.id === id);
    check(
      old &&
        old.project === m.project &&
        old.contact === m.contact &&
        old.id !== m.id,
      "Invalid merge",
    );
  }
  const origins = [...(m.origins || [])];
  for (const other of db.memories.filter((i) => replace.includes(i.id))) {
    origins.push(...(other.origins || []));
    if (other.source)
      origins.push({ source: other.source, sourceTurn: other.sourceTurn });
  }
  m.origins = [
    ...new Map(origins.map((x) => [x.source + x.sourceTurn, x])).values(),
  ];
  db.memories = db.memories.filter((i) => !replace.includes(i.id));
}
