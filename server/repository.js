import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { keyStorage } from "./key-storage.js";
import { state, privateData, uid, check, modes } from "./schema.js";
export const MAX_SNAPSHOT = 64 * 1024 * 1024;
export function prune(db) {
  const days = db.settings.retention;
  if (days)
    db.threads = db.threads.filter(
      (t) => Date.now() - Date.parse(t.updated) < days * 86400000,
    );
}
export function validateLinks(db) {
  const links = Object.fromEntries(
    ["projects", "tasks", "contacts", "personas"].map((kind) => [
      kind,
      new Set(db[kind].map((r) => r.id)),
    ]),
  );
  const has = (kind, id) => !id || links[kind].has(id);
  for (const row of [
    ...db.threads,
    ...db.tasks,
    ...db.memories,
    ...db.knowledge,
  ]) {
    check(has("projects", row.project), "Invalid project link");
    check(has("contacts", row.contact), "Invalid contact link");
  }
  const successors = new Map(db.tasks.map((t) => [t.id, t.next]));
  const visited = new Set();
  for (const task of db.tasks) {
    const path = new Set();
    let cursor = task.id;
    while (cursor && !visited.has(cursor)) {
      check(!path.has(cursor), "Circular recurring task link");
      path.add(cursor);
      cursor = successors.get(cursor);
    }
    for (const id of path) visited.add(id);
  }
  for (const task of db.tasks)
    check(
      has("tasks", task.next) && task.id !== task.next,
      "Invalid recurring task link",
    );
  check(has("contacts", db.settings.contact), "Invalid selected contact");
  check(
    Object.hasOwn(modes, db.settings.mode) || has("personas", db.settings.mode),
    "Invalid personality",
  );
}

export class Repository {
  #queue = Promise.resolve();
  #keys = keyStorage();
  epoch = 0;
  constructor(dir) {
    this.dir = dir;
  }
  async read(name) {
    try {
      return JSON.parse(await readFile(join(this.dir, name + ".json"), "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw new Error(
        "Cannot load " +
          name +
          ".json. Preserve the data directory and restore a verified backup.",
      );
    }
  }
  async write(name, value) {
    if (name === "private") value = await this.#keys.encode(value);
    if (name === "transaction")
      value = { ...value, private: await this.#keys.encode(value.private) };
    const path = join(this.dir, name + ".json"),
      tmp = path + "." + uid() + ".tmp",
      json = JSON.stringify(value);
    if (name === "owner")
      check(
        Buffer.byteLength(json) <= MAX_SNAPSHOT,
        "Local storage limit reached (64 MiB). Export a backup and remove unused records.",
        413,
      );
    try {
      await writeFile(tmp, json, { mode: 0o600, flush: true });
      await rename(tmp, path);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
  }
  async rollback(old) {
    await this.write("private", privateData.parse(old.private));
    await this.write("owner", state.parse(old.owner));
    await unlink(join(this.dir, "transaction.json"));
  }
  async open() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const old = await this.read("transaction");
    if (old) {
      old.private = await this.#keys.decode(old.private);
      await this.rollback(old);
    }
    for (const [name, schema] of Object.entries({
      owner: state,
      private: privateData,
    })) {
      const raw = (await this.read(name)) ?? {};
      if (raw.version === 0) raw.version = 1;
      this[name] = schema.parse(
        name === "private" ? await this.#keys.decode(raw) : raw,
      );
      if (name === "private" && raw.key && process.platform === "win32")
        await this.write("private", this.private);
    }
    // Repair old recurrence links left behind by deleting a successor in v1.
    const taskIDs = new Set(this.owner.tasks.map((t) => t.id));
    for (const task of this.owner.tasks)
      if (task.next && !taskIDs.has(task.next)) task.next = "";
    if (this.owner.settings.retention) await this.update(prune);
    return this;
  }
  enqueue(fn) {
    const job = this.#queue.then(() => {
      check(!this.failed, "Storage recovery required. Restart COCO.", 503);
      return fn();
    });
    this.#queue = job.catch(() => {});
    return job;
  }
  update(fn, name = "owner") {
    return this.enqueue(async () => {
      const draft = structuredClone(this[name]),
        result = await fn(draft);
      const value = (name === "owner" ? state : privateData).parse(draft);
      await this.write(name, value);
      this[name] = value;
      if (name === "private" && !value.key) this.#keys.clear();
      return result;
    });
  }
  // An interrupted two-file update restores both previous snapshots at startup.
  transaction(fn) {
    return this.enqueue(async () => {
      const old = { owner: this.owner, private: this.private },
        draft = structuredClone(old);
      await fn(draft.owner, draft.private);
      const owner = state.parse(draft.owner),
        priv = privateData.parse(draft.private);
      await this.write("transaction", old);
      try {
        await this.write("owner", owner);
        await this.write("private", priv);
        await unlink(join(this.dir, "transaction.json"));
      } catch (e) {
        try {
          await this.rollback(old);
        } catch {
          this.failed = true;
        }
        throw e;
      }
      this.owner = owner;
      this.private = priv;
      if (!priv.key) this.#keys.clear();
    });
  }
}
