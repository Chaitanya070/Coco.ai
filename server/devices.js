import express from "express";
import { randomBytes, createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { uid, check, permissions } from "./schema.js";
import { chat } from "./chat.js";
import { daily, prioritized } from "./daily.js";
import { safeError, capabilities } from "./gemini.js";
const token = () => randomBytes(32).toString("base64url");
const digest = (s) => createHash("sha256").update(s).digest("hex");
export function hardware(repo, provider) {
  const api = express(),
    admin = express.Router(),
    jobs = new Map(),
    seen = new Map();
  let invite;
  function cancel(id) {
    for (const [key, job] of jobs)
      if (!id || id === job.device) {
        job.controller.abort();
        jobs.delete(key);
      }
  }
  function reset() {
    cancel();
    invite = null;
    seen.clear();
  }
  admin.get("/", (req, res) =>
    res.json(
      repo.private.devices.map(({ hash, ...d }) => ({
        ...d,
        lastSeen: seen.get(d.id),
      })),
    ),
  );
  admin.post("/pair", (req, res) => {
    const { title, permissions: scope } = z
      .strictObject({ title: z.string().trim().min(1).max(80), permissions })
      .parse(req.body);
    const code = token();
    invite = {
      hash: digest(code),
      expires: Date.now() + 120000,
      title,
      permissions: scope,
    };
    res.json({ code, expires: invite.expires });
  });
  admin.patch("/:id", async (req, res) => {
    const p = permissions.parse(req.body);
    await repo.update((d) => {
      const item = d.devices.find((x) => x.id === req.params.id);
      check(item);
      item.permissions = p;
    }, "private");
    cancel(req.params.id);
    res.sendStatus(204);
  });
  admin.delete("/:id", async (req, res) => {
    await repo.update((d) => {
      d.devices = d.devices.filter((x) => x.id !== req.params.id);
    }, "private");
    cancel(req.params.id);
    res.sendStatus(204);
  });
  api.disable("x-powered-by");
  api.use(
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      check(!req.headers.origin, "Browser access denied", 403);
      next();
    },
    rateLimit({ limit: 90, windowMs: 60000 }),
  );
  api.post(
    "/v1/pair",
    rateLimit({ limit: 8, windowMs: 60000 }),
    express.json({ limit: "2kb" }),
    async (req, res) => {
      check(
        invite &&
          invite.expires > Date.now() &&
          invite.hash === digest(String(req.body?.code)),
        "Pairing code invalid or expired",
        401,
      );
      const { title, permissions } = invite;
      invite = null;
      const id = uid(),
        secret = token(),
        expires = new Date(Date.now() + 30 * 86400000).toISOString();
      await repo.update((d) => {
        d.devices.push({
          id,
          title,
          permissions,
          expires,
          hash: digest(secret),
        });
      }, "private");
      res.status(201).json({ id, token: secret, expires, permissions });
    },
  );
  api.use("/v1", (req, res, next) => {
    const match = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || "");
    const d =
      match &&
      repo.private.devices.find(
        (i) =>
          i.hash === digest(match[1]) && Date.parse(i.expires) > Date.now(),
      );
    check(d, "Pair again", 401);
    req.device = d;
    seen.set(d.id, new Date().toISOString());
    for (const [key, j] of jobs)
      if (j.expires < Date.now()) {
        j.controller.abort();
        jobs.delete(key);
      }
    next();
  });
  api.get("/v1/status", (req, res) =>
    res.json({
      id: req.device.id,
      expires: req.device.expires,
      serverTime: new Date().toISOString(),
      configured: !!(repo.private.key || process.env.GEMINI_API_KEY),
    }),
  );
  api.get("/v1/settings", (req, res) => {
    const { assistant, language, zone, mode, model, memory } =
        repo.owner.settings,
      p = req.device.permissions;
    res.json({
      assistant,
      language,
      zone,
      mode,
      permissions: p,
      memory: p.memory && memory,
      audio: p.audio && capabilities(model).media,
      owner:
        p.profile && repo.owner.settings.shared.includes("name")
          ? repo.owner.profile.name
          : undefined,
      projects: p.projects
        ? repo.owner.projects.map(({ id, title }) => ({ id, title }))
        : undefined,
    });
  });
  api.get("/v1/notifications", (req, res) => {
    check(req.device.permissions.notifications, "Permission denied", 403);
    res.json(
      prioritized(repo.owner, daily(repo.owner).pending)
        .filter(
          (t) =>
            t.kind === "Reminder" &&
            (!t.project || req.device.permissions.projects),
        )
        .slice(0, 12)
        .map(({ id, title, due }) => ({ id, title, due })),
    );
  });
  api.post("/v1/requests", express.json({ limit: "7mb" }), (req, res) => {
    const d = req.device,
      p = d.permissions;
    const body = z
      .strictObject({
        requestId: z.uuid(),
        session: z.uuid().optional(),
        project: z.uuid().optional(),
        text: z.string().trim().min(1).max(6000).optional(),
        audio: z
          .strictObject({
            mime: z.enum(["audio/wav", "audio/mpeg"]),
            data: z.base64().max(6000000),
          })
          .optional(),
      })
      .parse(req.body);
    check(body.text || body.audio);
    check(
      (!body.audio || p.audio) &&
        (!body.text || p.text) &&
        (!body.project || p.projects),
      "Permission denied",
      403,
    );
    const key = d.id + body.requestId,
      hash = digest(JSON.stringify(body)),
      existing = jobs.get(key);
    if (existing) {
      check(existing.hash === hash, "Request ID already used", 409);
      return res.status(202).json(existing.result);
    }
    check(
      jobs.size < 300 &&
        ![...jobs.values()].some(
          (j) => j.device === d.id && j.result.status === "pending",
        ),
      "Device busy",
      429,
    );
    const prior = repo.owner.threads.find(
      (t) =>
        t.device === d.id &&
        t.turns.some((a) => a.requestId === body.requestId),
    );
    if (prior) {
      const answer = prior.turns.find((a) => a.requestId === body.requestId);
      check(
        answer.requestScope === JSON.stringify(p),
        "Device permissions changed",
        403,
      );
      check(answer.requestHash === hash, "Request ID already used", 409);
      const result = {
        requestId: body.requestId,
        status: "complete",
        session: prior.id,
        text: answer.text,
      };
      jobs.set(key, {
        controller: new AbortController(),
        device: d.id,
        hash,
        expires: Date.now() + 900000,
        result,
      });
      return res.status(202).json(result);
    }
    const controller = new AbortController(),
      job = {
        controller,
        device: d.id,
        hash,
        expires: Date.now() + 900000,
        result: { requestId: body.requestId, status: "pending" },
      };
    jobs.set(key, job);
    res.status(202).json(job.result);
    let answer = "";
    chat(
      repo,
      {
        text: body.text || "Respond to the spoken request.",
        files: body.audio ? [{ ...body.audio, name: "voice" }] : [],
        thread: body.session,
        project: body.project,
        memory: p.memory,
      },
      (e) => {
        if (e.delta) answer += e.delta;
      },
      controller.signal,
      provider,
      { ...d, requestId: body.requestId, requestHash: hash },
    )
      .then(({ id }) =>
        Object.assign(job.result, {
          status: "complete",
          session: id,
          text: answer,
        }),
      )
      .catch((e) =>
        Object.assign(job.result, { status: "failed", error: safeError(e) }),
      );
  });
  api.get("/v1/responses/:id", (req, res) => {
    const job = jobs.get(req.device.id + req.params.id);
    check(job, "Request unavailable", 404);
    res.json(job.result);
  });
  api.use((err, req, res, next) =>
    res.status(err.status || 400).json({ error: safeError(err) }),
  );
  return { admin, api, reset };
}
