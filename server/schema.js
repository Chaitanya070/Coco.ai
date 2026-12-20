import { z } from "zod";
import { DateTime } from "luxon";
export const uid = () => crypto.randomUUID();
export function check(condition, message = "Invalid request", status = 400) {
  if (!condition)
    throw Object.assign(new Error(message), { public: true, status });
}
const str = z.string().trim().max(4000),
  short = z.string().trim().max(160),
  required = short.min(1),
  id = z.uuid(),
  flag = z.boolean(),
  range = (min, max) => z.number().min(min).max(max),
  level = range(0, 100),
  ref = id.or(z.literal("")).default(""),
  stamp = z.iso.datetime(),
  day = z.iso.date(),
  time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  local = z.iso
    .datetime({ local: true, precision: -1 })
    .or(day)
    .or(z.literal(""))
    .default("");
const traits = {
  warmth: level.default(75),
  creativity: level.default(80),
  directness: level.default(85),
  humor: level.default(45),
  proactivity: level.default(70),
  formality: level.default(40),
};
const persona = {
  ...traits,
  tone: short.default("Adaptive"),
  language: short.default("Multilingual"),
  length: short.default("Adaptive"),
  instructions: str.default(""),
};
export const modes = {
  Adaptive:
    "Adapt to the situation and challenge incorrect assumptions respectfully.",
  "Personal Companion": "Listen warmly and offer practical support.",
  "Professional Assistant": "Be polished, clear and organized.",
  "Software Developer": "Emphasize correctness, maintainability and tests.",
  "Creative Director": "Develop imaginative, original concepts.",
  "Business Strategist": "Compare tradeoffs and quantify assumptions.",
  "Research Assistant":
    "Separate evidence from uncertainty and cite verifiable sources.",
  "Study Tutor": "Scaffold learning with examples and questions.",
  "Communication Assistant": "Write naturally for the audience.",
  "Critical Thinking Partner": "Test assumptions and look for counterexamples.",
};
export const fields = [
  "name",
  "fullName",
  "pronouns",
  "nicknames",
  "address",
  "education",
  "profession",
  "skills",
  "interests",
  "hobbies",
  "longTermGoals",
  "shortTermGoals",
  "values",
  "communication",
  "dates",
  "projects",
  "tools",
  "routines",
  "people",
  "languages",
];
export const profile = z.strictObject(
  Object.fromEntries(fields.map((f) => [f, str.default("")])),
);
export const modelName = z.string().regex(/^gemini-[a-z0-9.\-]{1,90}$/);
export const settings = z.strictObject({
  ...persona,
  mode: required.default("Adaptive"),
  zone: short
    .refine((s) => DateTime.now().setZone(s).isValid)
    .default("Asia/Kolkata"),
  shared: z.array(z.enum(fields)).default(["name"]),
  greeting: short.default(""),
  start: z
    .enum([
      "Overview",
      "Daily Intelligence",
      "Conversations",
      "Projects",
      "Tasks",
    ])
    .default("Overview"),
  assistant: required.default("COCO"),
  model: modelName.default("gemini-3.1-flash-lite"),
  advanced: modelName.default("gemini-2.5-pro"),
  fallback: modelName.or(z.literal("")).default(""),
  temperature: range(0, 2).default(1),
  topP: range(0.01, 1).default(0.95),
  output: range(256, 32768).int().default(4096),
  timeout: range(10, 300).default(90),
  budget: range(2048, 50000).int().default(6000),
  inputRate: range(0, 999).default(0),
  outputRate: range(0, 999).default(0),
  prices: z
    .record(
      modelName,
      z.strictObject({ inputRate: range(0, 999), outputRate: range(0, 999) }),
    )
    .default({}),
  stream: flag.default(true),
  enter: flag.default(true),
  memory: flag.default(true),
  suggest: flag.default(true),
  sensitive: flag.default(false),
  limit: range(1, 25).int().default(6),
  cross: flag.default(false),
  temporary: flag.default(false),
  retention: range(0, 3650).int().default(0),
  memoryDays: range(0, 3650).int().default(0),
  knowledge: flag.default(false),
  theme: z.enum(["AMOLED", "Dark", "Light", "Custom"]).default("AMOLED"),
  accent: z
    .string()
    .regex(/^#[a-fA-F0-9]{6}$/)
    .default("#a99aff"),
  background: z
    .string()
    .regex(/^#[a-fA-F0-9]{6}$/)
    .default("#101321"),
  font: short.default("Inter"),
  size: range(14, 20).default(15),
  radius: range(6, 28).default(18),
  compact: flag.default(false),
  motion: flag.default(true),
  collapsed: flag.default(false),
  orb: z.enum(["Aurora", "Ice", "Violet"]).default("Aurora"),
  voice: flag.default(true),
  speech: short.default(""),
  speed: range(0.5, 2).default(1),
  pitch: range(0.1, 2).default(1),
  locale: short.default("en-IN"),
  playback: flag.default(false),
  mute: flag.default(false),
  proactive: flag.default(true),
  morning: time.default("08:00"),
  evening: time.default("20:00"),
  routines: flag.default(false),
  notifications: flag.default(false),
  brief: z
    .array(
      z.enum([
        "Reminders",
        "Projects",
        "Tasks",
        "Deadlines",
        "Priorities",
        "Conflicts",
      ]),
    )
    .default([
      "Reminders",
      "Projects",
      "Tasks",
      "Deadlines",
      "Priorities",
      "Conflicts",
    ]),
  neglect: range(1, 180).int().default(7),
  contact: ref,
  debug: flag.default(false),
  setupStep: range(0, 4).int().default(0),
  autoLock: range(0, 1440).int().default(30),
  setup: flag.default(false),
});
export const categories = [
  "Identity",
  "Preferences",
  "Relationships",
  "Projects",
  "Goals",
  "Experiences",
  "Decisions",
  "Routines",
  "Important facts",
  "Temporary context",
];
export const secret = (s) =>
  /(?:pass(?:word|code|wd)|secret|api[ _-]?key|access[ _-]?token|bearer|private key|auth[ _-]?token|credential|otp)\b|AIza[\w-]{20}|sk-[\w-]{16}|gh[pousr]_[\w-]{20}|eyJ[\w-]{15}\.|-----BEGIN .*KEY|[A-Za-z0-9_\-]{38,}/i.test(
    s,
  );
const base = { id, created: stamp, updated: stamp },
  linked = { ...base, project: ref },
  named = { ...linked, title: required };
export const records = {
  memories: z
    .strictObject({
      ...named,
      content: str.min(1),
      category: z.enum(categories).default("Important facts"),
      tags: z.array(short).max(30).default([]),
      source: ref,
      sourceTurn: ref,
      origins: z
        .array(z.strictObject({ source: id, sourceTurn: ref }))
        .default([]),
      importance: range(1, 10).default(5),
      confidence: level.default(100),
      expires: local,
      approved: flag.default(false),
      sensitive: flag.default(false),
      disabled: flag.default(false),
      pinned: flag.default(false),
      accessed: stamp.optional(),
      origin: z.enum(["Owner", "Suggestion", "Import"]).default("Owner"),
      contact: ref,
    })
    .refine(
      (m) => !secret([m.title, m.content, ...m.tags].join(" ")),
      "Credentials cannot be memories",
    ),
  projects: z.strictObject({
    ...base,
    title: required,
    description: str.default(""),
    goals: str.default(""),
    phase: short.default(""),
    status: z.enum(["Active", "Paused", "Completed"]).default("Active"),
    notes: str.default(""),
    decisions: str.default(""),
    instructions: str.default(""),
    due: local,
  }),
  tasks: z
    .strictObject({
      ...named,
      notes: str.default(""),
      kind: z.enum(["Task", "Reminder", "Milestone"]).default("Task"),
      priority: z.enum(["High", "Normal", "Low"]).default("Normal"),
      category: short.default(""),
      due: local,
      repeat: z.enum(["None", "Daily", "Weekly", "Monthly"]).default("None"),
      done: flag.default(false),
      completed: stamp.optional(),
      next: ref,
      anchor: range(1, 31).int().optional(),
      occurrence: ref,
    })
    .refine(
      (t) => !!t.due || (t.kind === "Task" && t.repeat === "None"),
      "A due date is required",
    ),
  reviews: z.strictObject({
    ...base,
    date: day,
    completed: z.string().max(1000000).default(""),
    incomplete: z.string().max(1000000).default(""),
    lessons: str.default(""),
    tomorrow: str.default(""),
  }),
  knowledge: z.strictObject({
    ...named,
    folder: short.default(""),
    content: z.string().trim().min(1).max(250000),
  }),
  contacts: z.strictObject({
    ...base,
    title: required,
    relationship: short.default(""),
    preferences: str.default(""),
    languages: short.default(""),
    instructions: str.default(""),
  }),
  personas: z.strictObject({
    ...base,
    title: required,
    description: str.default(""),
    ...persona,
  }),
};
const trace = z.strictObject({
  mode: short.optional(),
  project: ref,
  contact: ref,
  tasks: z.array(id).default([]),
  available: z.array(short).default([]),
  omitted: z.array(short).default([]),
  revisions: z.record(z.string(), short).optional(),
  memories: z.array(
    z.object({ id, reasons: z.array(short), score: z.number() }),
  ),
  documents: z.array(id),
  profile: z.array(short),
  chars: z.number(),
  turns: z.number(),
  tools: z.array(short),
  model: short,
});
export const turn = z.strictObject({
  id,
  role: z.enum(["user", "model"]),
  text: z.string().max(250000),
  at: stamp,
  trace: trace.optional(),
  proposals: z
    .array(
      z.strictObject({
        id,
        title: required,
        due: local,
        priority: records.tasks.shape.priority,
        kind: z.enum(["Task", "Reminder"]),
        project: ref,
        expires: stamp,
      }),
    )
    .optional(),
  requestId: id.optional(),
  requestHash: short.optional(),
  requestScope: short.optional(),
  files: z.array(short).optional(),
});
export const thread = z.strictObject({
  ...named,
  contact: ref,
  replies: flag.default(false),
  memory: flag.default(true),
  turns: z.array(turn),
  summary: str.default(""),
  archived: flag.default(false),
  pinned: flag.default(false),
  device: ref,
});
export const state = z.strictObject({
  version: z.literal(1).default(1),
  configRevision: ref,
  profileRevision: ref,
  profile: profile.prefault({}),
  settings: settings.prefault({}),
  ...Object.fromEntries(
    Object.entries({ ...records, threads: thread }).map(([k, v]) => [
      k,
      z
        .array(v)
        .default([])
        .refine((a) => a.length === new Set(a.map((i) => i.id)).size),
    ]),
  ),
  usage: z
    .array(
      z.object({
        model: short,
        input: z.number(),
        output: z.number(),
        cost: z.number().nullable(),
        at: stamp,
      }),
    )
    .default([]),
});
export const permissions = z.strictObject({
  text: flag.default(true),
  audio: flag.default(false),
  memory: flag.default(false),
  profile: flag.default(false),
  projects: flag.default(false),
  notifications: flag.default(false),
});
export const privateData = z.strictObject({
  version: z.literal(1).default(1),
  lock: z.string().default(""),
  key: z.string().default(""),
  devices: z
    .array(
      z.strictObject({
        id,
        title: required,
        hash: z.string(),
        expires: stamp,
        permissions,
      }),
    )
    .default([]),
});
