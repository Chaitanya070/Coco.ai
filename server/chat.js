import { z } from "zod";
import { uid, check, thread, modelName } from "./schema.js";
import { buildContext } from "./context.js";
import { generate, capabilities } from "./gemini.js";
import { registry } from "./tools.js";
import { suggest } from "./memory.js";
const ref = z.uuid().or(z.literal("")).default("");
const file = z
  .strictObject({
    name: z.string().max(160),
    mime: z.enum([
      "image/png",
      "image/jpeg",
      "image/webp",
      "application/pdf",
      "audio/wav",
      "audio/mpeg",
      "text/plain",
    ]),
    data: z.base64().min(4).max(7000000),
  })
  .refine((f) => {
    const b = Buffer.from(f.data, "base64"),
      s = b.toString("latin1", 0, 12);
    return {
      "image/png": s.startsWith("\x89PNG\r\n\x1a\n"),
      "image/jpeg": b[0] === 255 && b[1] === 216,
      "image/webp": s.startsWith("RIFF") && s.endsWith("WEBP"),
      "application/pdf": s.startsWith("%PDF-"),
      "audio/wav": s.startsWith("RIFF") && s.endsWith("WAVE"),
      "audio/mpeg":
        s.startsWith("ID3") || (b[0] === 255 && (b[1] & 224) === 224),
      "text/plain": !b.includes(0) && !b.toString().includes("\uFFFD"),
    }[f.mime];
  });
const request = z.strictObject({
  text: z.string().trim().min(1).max(80000),
  files: z.array(file).max(4).default([]),
  thread: ref,
  project: ref,
  contact: ref,
  replies: z.boolean().default(false),
  mode: z.string().max(160).optional(),
  model: modelName.optional(),
  memory: z.boolean().default(true),
  temporary: z.boolean().default(false),
  history: z
    .array(
      z.strictObject({
        role: z.enum(["user", "model"]),
        text: z.string().max(250000),
      }),
    )
    .max(14)
    .default([]),
  branchAt: z.number().int().min(0).optional(),
});
export const keyOf = (repo) => repo.private.key || process.env.GEMINI_API_KEY;
export async function chat(
  repo,
  raw,
  emit,
  abort,
  provider = generate,
  device = null,
) {
  const epoch = repo.epoch,
    r = request.parse(raw),
    db = repo.owner,
    s = db.settings,
    apiKey = keyOf(repo);
  check(apiKey, "Connect Gemini in Settings to send a message.", 428);
  check(
    !r.files.length || capabilities(r.model || s.model).media,
    "This model does not support attachments",
  );
  const current = r.thread && db.threads.find((t) => t.id === r.thread);
  check(
    !r.thread ||
      (current && !r.temporary && (!device || current.device === device.id)),
    "Conversation unavailable",
    404,
  );
  if (current) {
    check(
      !s.retention ||
        Date.now() - Date.parse(current.updated) < s.retention * 86400000,
      "Conversation expired",
      410,
    );
    r.project = current.project;
    r.memory = r.memory && current.memory !== false;
    if (!device) {
      r.contact = current.contact || r.contact;
      r.replies = current.replies || r.replies;
    }
  }
  if (r.temporary) {
    r.project = "";
    r.contact = "";
  }
  const history = r.temporary
    ? r.history
    : current
      ? current.turns.slice(0, r.branchAt)
      : [];
  const context = buildContext(db, r, history, device?.permissions),
    signal = AbortSignal.any([abort, AbortSignal.timeout(s.timeout * 1000)]);
  context.replies = r.replies;
  const proposals = [];
  const tools = registry(db, context, device?.permissions, (event) => {
    if (event.proposal) {
      event.proposal = {
        ...event.proposal,
        id: uid(),
        expires: new Date(Date.now() + 7 * 86400000).toISOString(),
      };
      proposals.push(event.proposal);
    }
    emit(event);
  });
  context.trace.available =
    context.replies || !capabilities(context.trace.model).tools
      ? []
      : tools.definitions.map((x) => x.name);
  let text = "";
  const started = new Date().toISOString();
  const usage = await provider({
    apiKey,
    context,
    tools,
    settings: s,
    signal,
    emit: (event) => {
      signal.throwIfAborted();
      if (event.delta) text += event.delta;
      emit(event);
    },
  });
  signal.throwIfAborted();
  check(text.trim(), "No text returned. Try a different prompt or model.", 502);
  const at = new Date().toISOString(),
    user = {
      id: uid(),
      text: r.text,
      role: "user",
      at: started,
      files: r.files.map((f) => f.name),
    },
    answer = {
      id: uid(),
      text,
      role: "model",
      at,
      trace: context.trace,
      proposals,
      ...(device?.requestId
        ? {
            requestId: device.requestId,
            requestHash: device.requestHash,
            requestScope: JSON.stringify(device.permissions),
          }
        : {}),
    };
  if (r.temporary) return { turns: [user, answer] };
  const id = current && r.branchAt === undefined ? current.id : uid();
  await repo.update((d) => {
    signal.throwIfAborted();
    check(
      repo.epoch === epoch,
      "Data changed. Discarded the previous request.",
      409,
    );
    if (device)
      check(
        repo.private.devices.some(
          (x) =>
            x.id === device.id &&
            x.hash === device.hash &&
            Date.parse(x.expires) > Date.now() &&
            JSON.stringify(x.permissions) ===
              JSON.stringify(device.permissions),
        ),
        "Device permissions changed",
        403,
      );
    const prev = current && d.threads.find((t) => t.id === current.id);
    check(
      !current || prev?.updated === current.updated,
      "Conversation changed. Reload before retrying.",
      409,
    );
    check(
      !r.project || d.projects.some((p) => p.id === r.project),
      "Project deleted",
      409,
    );
    const item = thread.parse({
      ...prev,
      ...(prev?.id === id ? {} : { archived: false, pinned: false }),
      memory: r.memory,
      id,
      device: device?.id || prev?.device || "",
      project: r.project,
      contact: d.contacts.some((c) => c.id === r.contact) ? r.contact : "",
      replies: r.replies,
      created: prev?.id === id ? prev.created : started,
      updated: at,
      title: prev?.id === id ? prev.title : r.text.slice(0, 74),
      turns: [
        ...(id === prev?.id
          ? prev.turns
          : history.map((t) => ({
              ...t,
              proposals: [],
              requestId: undefined,
              requestHash: undefined,
            }))),
        user,
        answer,
      ],
      summary: context.summary,
    });
    d.threads = [item, ...d.threads.filter((t) => t.id !== id)];
    for (const m of d.memories)
      if (context.trace.memories.some((x) => x.id === m.id)) m.accessed = at;
    if (r.memory && !device && (!r.contact || item.contact))
      suggest(d, r.text, item, user);
    const price =
      s.prices[context.trace.model] ??
      (context.trace.model === s.model ? s : null);
    const cost =
      price?.inputRate && price.outputRate
        ? (price.inputRate * usage.input + price.outputRate * usage.output) /
          1e6
        : null;
    d.usage = [
      { model: context.trace.model, at, ...usage, cost },
      ...d.usage,
    ].slice(0, 1000);
  });
  return { id };
}
