import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { lockRoutes } from "./lock.js";
import { chat, keyOf } from "./chat.js";
import {
  state,
  settings,
  profile,
  check,
  records,
  uid,
  modes,
  categories,
  modelName,
} from "./schema.js";
import { discover, defaults, capabilities, safeError } from "./gemini.js";
import { MAX_SNAPSHOT, prune, validateLinks } from "./repository.js";
import { reviewIndex, expiry, usable } from "./memory.js";
import { daily } from "./daily.js";
import { save, remove } from "./records.js";
export function appFor(
  repo,
  { provider, hardware, listModels = discover } = {},
) {
  const app = express();
  let models = defaults,
    verifiedModel = "",
    diagnostics = [];
  const keySchema = z.string().trim().min(16).max(512);
  const jobs = new Set();
  const invalidate = () => {
    repo.epoch++;
    for (const job of jobs) job.abort();
    hardware?.reset();
  };
  const ordinary = express.json({ limit: "12mb" }),
    large = express.json({ limit: MAX_SNAPSHOT });
  function resetModels() {
    models = defaults;
    verifiedModel = "";
  }
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "upgrade-insecure-requests": null,
          "default-src": ["'self'"],
          "script-src": ["'self'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "img-src": ["'self'", "data:", "blob:"],
          "media-src": ["'self'", "data:", "blob:"],
          "frame-ancestors": ["'none'"],
        },
      },
      strictTransportSecurity: false,
    }),
  );
  app.use((req, res, next) => {
    check(
      /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || ""),
      "Local access only",
      403,
    );
    if (req.headers.origin)
      check(
        req.headers.origin === "http://" + req.headers.host,
        "Origin denied",
        403,
      );
    next();
  });
  app.use(
    "/api",
    rateLimit({ windowMs: 60000, limit: 240 }),
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      check(req.get("X-Coco") === "local", "Open COCO locally", 403);
      next();
    },
    (req, res, next) =>
      (["/restore", "/import"].includes(req.path) ? large : ordinary)(
        req,
        res,
        next,
      ),
  );
  lockRoutes(app, repo);
  app.use("/api", async (req, res, next) => {
    const { retention } = repo.owner.settings;
    if (
      retention &&
      repo.owner.threads.some(
        (t) => Date.now() - Date.parse(t.updated) >= retention * 86400000,
      )
    )
      await repo.update(prune);
    next();
  });
  app.get("/api/state", async (req, res) => {
    const d = repo.owner,
      s = d.settings;
    const registry = [
      ...new Set([s.model, s.advanced, s.fallback, ...models].filter(Boolean)),
    ].map((name) => ({
      name,
      ...capabilities(name),
      available:
        models === defaults
          ? null
          : models.includes(name) || name === verifiedModel,
      verified: name === verifiedModel,
    }));
    const review = reviewIndex(d.memories);
    res.json({
      ...d,
      diagnostics: s.debug ? diagnostics : [],
      registry,
      modes,
      categories,
      hardware: !!hardware && !hardware.unavailable,
      locked: !!repo.private.lock,
      key: repo.private.key
        ? "Saved locally"
        : keyOf(repo)
          ? "Environment"
          : "Not connected",
      daily: daily(d),
      review: Object.fromEntries(
        d.memories.map((m) => [
          m.id,
          {
            expired: expiry(m, s) <= Date.now(),
            usable: usable(m, s),
            issues: review(m),
          },
        ]),
      ),
    });
  });
  app.get("/api/daily", (req, res) => res.json(daily(repo.owner)));
  app.post("/api/config", async (req, res) => {
    const data = z
      .strictObject({
        key: keySchema.optional(),
        revision: z.string().optional(),
        settings: settings.partial().optional(),
        profile: profile.partial().optional(),
      })
      .parse(req.body);
    const change = (d, p) => {
      check(
        data.revision === undefined || data.revision === d.configRevision,
        "Settings changed elsewhere. Reload before saving.",
        409,
      );
      for (const k of ["settings", "profile"])
        for (const field of Object.keys(req.body[k] || {}))
          d[k][field] = data[k][field];
      if (
        data.settings?.inputRate !== undefined ||
        data.settings?.outputRate !== undefined
      ) {
        const { model, inputRate, outputRate } = d.settings;
        d.settings.prices[model] = { inputRate, outputRate };
      }
      if (data.profile || req.body.settings?.shared) d.profileRevision = uid();
      d.configRevision = uid();
      prune(d);
      if (data.key) p.key = data.key;
    };
    if (data.key) {
      await repo.transaction(change);
      resetModels();
    } else await repo.update(change);
    res.sendStatus(204);
  });
  app.post("/api/key", async (req, res) => {
    const key = z
      .string()
      .trim()
      .min(16)
      .max(512)
      .or(z.literal(""))
      .parse(req.body.key);
    await repo.update((d) => {
      d.key = key;
    }, "private");
    resetModels();
    res.sendStatus(204);
  });
  app.post(
    "/api/test",
    rateLimit({ windowMs: 60000, limit: 8 }),
    async (req, res) => {
      const original = keyOf(repo),
        key = req.body?.key ? keySchema.parse(req.body.key) : original;
      const model = modelName.parse(
        req.body?.model ?? repo.owner.settings.model,
      );
      const offered = await listModels(key);
      check(
        original === keyOf(repo),
        "The key changed during testing. Test again.",
        409,
      );
      if (key === original) {
        models = offered;
        verifiedModel = "";
      }
      // Exercise the chat path without using any real conversations, owner
      // preferences, notes or profile fields as test data.
      const probe = {
        private: { key },
        owner: state.parse({
          settings: {
            stream: repo.owner.settings.stream,
            output: 256,
            timeout: 30,
          },
        }),
      };
      const controller = new AbortController();
      res.on("close", () => controller.abort());
      try {
        await chat(
          probe,
          { text: "Reply only with OK.", model, temporary: true },
          () => {},
          controller.signal,
          provider,
        );
        check(
          original === keyOf(repo),
          "The key changed during testing. Test again.",
          409,
        );
        if (key === original) verifiedModel = model;
        res.json({ models: offered, model, verified: true });
      } catch (err) {
        res.json({
          models: offered,
          model,
          verified: false,
          error: safeError(err),
        });
      }
    },
  );
  app.post("/api/records/:kind", async (req, res) =>
    res.json(await repo.update((d) => save(d, req.params.kind, req.body))),
  );
  app.delete("/api/records/:kind/:id", async (req, res) => {
    await repo.update((d) => remove(d, req.params.kind, req.params.id));
    res.sendStatus(204);
  });
  app.post("/api/proposals/dismiss", async (req, res) => {
    const id = z.uuid().parse(req.body.id);
    await repo.update((d) => {
      for (const thread of d.threads)
        for (const turn of thread.turns)
          if (turn.proposals)
            turn.proposals = turn.proposals.filter((p) => p.id !== id);
    });
    res.sendStatus(204);
  });
  app.post("/api/import", async (req, res) => {
    const list = z.array(records.memories).parse(req.body);
    await repo.update((d) => {
      for (const m of list) {
        check(
          !m.project || d.projects.some((p) => p.id === m.project),
          "Unknown project",
        );
        check(
          !m.contact || d.contacts.some((p) => p.id === m.contact),
          "Unknown contact",
        );
        d.memories.push({
          ...m,
          id: uid(),
          approved: false,
          origin: "Import",
          source: "",
          sourceTurn: "",
          origins: [],
          accessed: undefined,
        });
      }
    });
    res.sendStatus(204);
  });
  app.get("/api/backup", (req, res) => {
    validateLinks(repo.owner);
    const snapshot = JSON.stringify(repo.owner);
    check(
      Buffer.byteLength(snapshot) <= MAX_SNAPSHOT,
      "Snapshot exceeds restore limit. Reduce stored data first.",
      413,
    );
    res.type("json").send(snapshot);
  });
  app.post("/api/restore", async (req, res) => {
    check(
      req.body?.version === 1 &&
        req.body.profile &&
        req.body.settings &&
        req.body.threads &&
        Object.keys(records).every((k) => Array.isArray(req.body[k])),
      "Invalid backup",
    );
    const data = state.parse(req.body);
    validateLinks(data);
    prune(data);
    data.configRevision = uid();
    invalidate();
    await repo.update((d) => {
      Object.assign(d, data);
    });
    invalidate();
    diagnostics = [];
    res.sendStatus(204);
  });
  app.post("/api/clear/:kind", async (req, res) => {
    const { kind } = req.params;
    check(
      ["threads", "memories", "all"].includes(kind) &&
        req.body.confirm === kind,
    );
    invalidate();
    if (kind === "all") {
      await repo.transaction((d, p) => {
        Object.assign(d, state.parse({ configRevision: uid() }));
        Object.assign(p, { key: "", lock: "", devices: [] });
      });
      resetModels();
    } else
      await repo.update((d) => {
        d[kind] = [];
      });
    invalidate();
    diagnostics = [];
    res.sendStatus(204);
  });
  if (hardware)
    app.use(
      "/api/devices",
      (req, res, next) => {
        check(!hardware.unavailable, "Device listener unavailable", 503);
        next();
      },
      hardware.admin,
    );
  app.post(
    "/api/chat",
    rateLimit({ limit: 25, windowMs: 60000 }),
    async (req, res) => {
      const controller = new AbortController();
      res.on("close", () => controller.abort());
      jobs.add(controller);
      const started = Date.now(),
        epoch = repo.epoch;
      let status = "ok";
      res.type("application/x-ndjson");
      const emit = (obj) => {
        if (!res.destroyed) res.write(JSON.stringify(obj) + "\n");
      };
      try {
        const done = await chat(
          repo,
          req.body,
          emit,
          controller.signal,
          provider,
        );
        emit({ done });
      } catch (e) {
        status = String(Number(e.status) || "interrupted");
        emit({ error: safeError(e) });
      }
      jobs.delete(controller);
      if (
        epoch === repo.epoch &&
        repo.owner.settings.debug &&
        !req.body?.temporary
      )
        diagnostics = [
          { at: new Date().toISOString(), ms: Date.now() - started, status },
          ...diagnostics,
        ].slice(0, 30);
      res.end();
    },
  );
  app.use(express.static("public", { index: "index.html", dotfiles: "deny" }));
  app.use((e, req, res, next) =>
    res.status(e.status || 400).json({ error: safeError(e) }),
  );
  return app;
}
