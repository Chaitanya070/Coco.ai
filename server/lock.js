import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { check } from "./schema.js";
const derive = promisify(scrypt);
const nonce = () => randomBytes(32).toString("hex");
async function matches(lock, password) {
  const [salt, hash] = lock.split(".");
  const result = await derive(password, salt, 64);
  return timingSafeEqual(result, Buffer.from(hash, "hex"));
}
export function lockRoutes(app, repo) {
  const sessions = new Map();
  function session(res) {
    const id = nonce();
    sessions.set(id, Date.now());
    res.cookie("coco_local", id, {
      httpOnly: true,
      sameSite: "strict",
      path: "/api",
    });
  }
  app.post(
    "/api/unlock",
    rateLimit({ limit: 8, windowMs: 60000 }),
    async (req, res) => {
      const password = z.string().min(10).max(256).parse(req.body.password);
      const lock = repo.private.lock;
      check(
        lock && (await matches(lock, password)) && lock === repo.private.lock,
        "Incorrect passphrase",
        403,
      );
      session(res);
      res.sendStatus(204);
    },
  );
  app.use("/api", (req, res, next) => {
    const cookie = req.headers.cookie?.match(
      /(?:^|;\s*)coco_local=([a-f0-9]{64})\b/,
    )?.[1];
    const minutes = repo.owner.settings.autoLock;
    if (minutes)
      for (const [id, when] of sessions)
        if (Date.now() - when >= minutes * 60000) sessions.delete(id);
    if (sessions.has(cookie) && req.path !== "/daily")
      sessions.set(cookie, Date.now());
    check(!repo.private.lock || sessions.has(cookie), "Locked", 423);
    next();
  });
  app.post("/api/lock", (req, res) => {
    sessions.clear();
    res.sendStatus(204);
  });
  app.post("/api/lock/config", async (req, res) => {
    const { password, current } = z
      .strictObject({
        password: z.string().min(10).max(256).or(z.literal("")),
        current: z.string().max(256).default(""),
      })
      .parse(req.body);
    await repo.update(async (d) => {
      if (d.lock)
        check(await matches(d.lock, current), "Incorrect passphrase", 403);
      const salt = nonce();
      d.lock = password
        ? salt + "." + (await derive(password, salt, 64)).toString("hex")
        : "";
    }, "private");
    sessions.clear();
    if (password) session(res);
    res.sendStatus(204);
  });
}
