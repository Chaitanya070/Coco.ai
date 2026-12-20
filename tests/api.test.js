import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { Repository } from "../server/repository.js";
import { appFor } from "../server/app.js";
import { hardware } from "../server/devices.js";
import { uid } from "../server/schema.js";
import { chat } from "../server/chat.js";
import { save } from "../server/records.js";
const fakeKey = "private-example-fixture";
test("imported memories return to review, restore validates, lock gates web access", async (t) => {
  const { owner, repo } = await setup(t);
  const item = (
    await owner("/api/records/memories", {
      title: "Music",
      content: "Jazz",
      approved: true,
    })
  ).data;
  assert.equal((await owner("/api/import", [item])).status, 204);
  assert.equal(repo.owner.memories[1].approved, false);
  assert.equal(
    (
      await owner("/api/import", [
        { ...item, content: "My password is secret" },
      ])
    ).status,
    400,
  );
  assert.equal(repo.owner.memories.length, 2);
  assert.equal(
    (await owner("/api/lock/config", { password: "test-only-phrase" })).status,
    204,
  );
  assert.equal((await owner("/api/backup")).status, 423);
  assert.equal(
    (await owner("/api/unlock", { password: "test-only-error" })).status,
    403,
  );
  assert.equal(
    (await owner("/api/unlock", { password: "test-only-phrase" })).status,
    204,
  );
});
async function setup(t, overrides = {}) {
  const dir = await mkdtemp(join(tmpdir(), "coco-repo-")),
    repo = await new Repository(dir).open();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const requests = [];
  const provider = async ({ emit, context }) => {
    requests.push(context);
    emit({ delta: "Hello " });
    emit({ delta: "there" });
    return { input: 12, output: 4 };
  };
  const hw = hardware(repo, provider);
  async function listen(app, local) {
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const url = "http://127.0.0.1:" + server.address().port;
    return async (
      path,
      body,
      method = body === undefined ? "GET" : "POST",
      extra = {},
    ) => {
      const response = await fetch(url + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(local && { "X-Coco": "local" }),
          ...extra,
        },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      return {
        status: response.status,
        text,
        data: response.headers
          .get("content-type")
          ?.startsWith("application/json")
          ? JSON.parse(text)
          : null,
      };
    };
  }
  const owner = await listen(
    appFor(repo, { provider, hardware: hw, ...overrides }),
    true,
  );
  const device = await listen(hw.api, false);
  await owner("/api/key", { key: fakeKey });
  return { repo, dir, owner, device, requests };
}
test("connection test checks actual generation and isolates owner data", async (t) => {
  const model = "gemini-2.5-flash-lite";
  const { owner, repo, requests } = await setup(t, {
    listModels: async () => [model],
  });
  repo.owner.settings.instructions = "private style instruction";
  const { data } = await owner("/api/test", { model });
  assert.equal(data.verified, true);
  assert.equal(requests[0].trace.model, model);
  assert.ok(!JSON.stringify(requests).includes("private style instruction"));
  assert.equal(repo.owner.threads.length, 0);
  assert.equal(repo.owner.usage.length, 0);
});
test("successful discovery cannot mask provider failure or expose secrets", async (t) => {
  const model = "gemini-3.6-flash";
  const { owner } = await setup(t, {
    listModels: async () => [model],
    provider: async () => {
      throw Object.assign(Error(fakeKey), { status: 503 });
    },
  });
  const { data, text } = await owner("/api/test", { model });
  assert.equal(data.verified, false);
  assert.match(data.error, /503/);
  assert.ok(!text.includes(fakeKey));
});
test("atomic queue, failed writes and private key separation survive reopening", async (t) => {
  const { owner, repo, dir } = await setup(t);
  await Promise.all(
    Array.from({ length: 8 }, () =>
      repo.update((d) => {
        d.settings.output++;
      }),
    ),
  );
  await assert.rejects(
    repo.update((d) => {
      d.settings.output = -100;
    }),
  );
  await owner("/api/config", {
    settings: { theme: "Light", memory: false },
    profile: { name: "Test" },
  });
  await owner("/api/config", { settings: { motion: false } });
  const opened = await new Repository(dir).open();
  assert.equal(opened.owner.settings.output, 4104);
  assert.equal(opened.owner.profile.name, "Test");
  assert.equal(opened.owner.settings.memory, false);
  assert.equal(opened.owner.settings.theme, "Light");
  assert.equal(opened.private.key, fakeKey);
  assert.deepEqual((await readdir(dir)).sort(), ["owner.json", "private.json"]);
  for (const path of [
    "/api/state",
    "/api/backup",
    "/data/private.json",
    "/.env",
  ]) {
    const res = await owner(path);
    assert.ok(!res.text.includes(fakeKey));
    if (!path.startsWith("/api")) assert.equal(res.status, 404);
  }
  assert.equal(
    (await owner("/api/config", { settings: { zone: "Invalid" } })).status,
    400,
  );
  assert.equal((await owner("/api/restore", { version: 1 })).status, 400);
  assert.equal(
    (
      await owner("/api/state", undefined, "GET", {
        Origin: "https://example.org",
      })
    ).status,
    403,
  );
});
test("stream, context inspection, memory lifecycle, deletion and temporary privacy", async (t) => {
  const { owner, dir, requests, repo } = await setup(t);
  const ask = async (body) =>
    (await owner("/api/chat", body)).text
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
  const first = await ask({ text: "I prefer jasmine tea" });
  assert.deepEqual(first.slice(0, 2), [
    { delta: "Hello " },
    { delta: "there" },
  ]);
  const thread = first[2].done.id;
  const m = repo.owner.memories[0];
  assert.equal(m.approved, false);
  assert.equal(
    (await owner("/api/records/memories", { id: m.id, approved: true })).status,
    200,
  );
  await ask({ thread, text: "Recommend tea" });
  assert.ok(repo.owner.memories[0].accessed);
  assert.equal(requests.at(-1).trace.memories[0].id, m.id);
  const backup = (await owner("/api/backup")).data;
  await owner("/api/records/memories", { id: m.id, disabled: true });
  await ask({ text: "Recommend tea" });
  assert.deepEqual(requests.at(-1).trace.memories, []);
  await owner("/api/records/memories/" + m.id, undefined, "DELETE");
  await ask({ thread, text: "Recommend tea" });
  assert.deepEqual(requests.at(-1).trace.memories, []);
  assert.equal(repo.owner.memories.length, 0);
  const old = await readFile(join(dir, "owner.json"), "utf8");
  await ask({ text: "I prefer hidden details", temporary: true });
  assert.deepEqual(requests.at(-1).trace.profile, []);
  assert.equal(await readFile(join(dir, "owner.json"), "utf8"), old);
  assert.equal((await owner("/api/restore", backup)).status, 204);
  const reopened = await new Repository(dir).open();
  assert.equal(reopened.owner.threads[0].turns.length, 4);
  assert.equal(reopened.owner.memories[0].approved, true);
});
test("invalid attachments, provider errors and cancellation never persist partial turns", async (t) => {
  const { repo, owner, requests } = await setup(t);
  const res = await owner("/api/chat", {
    text: "x",
    files: [{ name: "invalid.png", mime: "image/png", data: "QUJD" }],
  });
  assert.match(res.text, /Invalid data/);
  assert.equal(requests.length, 0);
  const controller = new AbortController();
  await assert.rejects(
    chat(
      repo,
      { text: "abort" },
      () => {},
      controller.signal,
      async ({ emit }) => {
        controller.abort();
        emit({ delta: "partial" });
      },
    ),
  );
  await assert.rejects(
    chat(
      repo,
      { text: "fail" },
      () => {},
      new AbortController().signal,
      async () => {
        throw Error("provider");
      },
    ),
  );
  assert.equal(repo.owner.threads.length, 0);
});
test("hardware pairing, replay, scoped sessions, audio permission, polling and revocation", async (t) => {
  const { owner, device, requests, repo } = await setup(t);
  assert.equal((await device("/v1/status")).status, 401);
  const invite = (
    await owner("/api/devices/pair", {
      title: "Pocket",
      permissions: { text: true },
    })
  ).data;
  const pair = (await device("/v1/pair", { code: invite.code })).data;
  assert.equal((await device("/v1/pair", { code: invite.code })).status, 401);
  assert.ok(!(await owner("/api/devices")).text.includes(pair.token));
  const call = (path, body) =>
    device("/v1/" + path, body, body ? "POST" : "GET", {
      Authorization: "Bearer " + pair.token,
    });
  const audio = {
    requestId: uid(),
    audio: { mime: "audio/wav", data: "UklGRgAAAABXQVZF" },
  };
  assert.equal((await call("requests", audio)).status, 403);
  const r = { requestId: uid(), text: "Hello" };
  assert.equal((await call("requests", r)).status, 202);
  const result = async (id) => {
    for (let i = 0; i < 60; i++) {
      const res = (await call("responses/" + id)).data;
      if (res.status !== "pending") return res;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw Error("Timed out");
  };
  const done = await result(r.requestId);
  assert.equal(done.text, "Hello there");
  assert.deepEqual(requests[0].trace.profile, []);
  assert.equal((await call("requests", r)).data.session, done.session);
  assert.equal(requests.length, 1);
  assert.equal((await call("requests", { ...r, text: "other" })).status, 409);
  await owner("/api/devices/" + pair.id, { text: true, audio: true }, "PATCH");
  await call("requests", { ...audio, session: done.session });
  assert.equal((await result(audio.requestId)).session, done.session);
  assert.equal(repo.owner.threads[0].turns.length, 4);
  await owner("/api/devices/" + pair.id, undefined, "DELETE");
  assert.equal((await call("status")).status, 401);
});
test("a late web reply cannot repopulate cleared, restored or reset records", async (t) => {
  const { owner, repo } = await setup(t);
  const backup = (await owner("/api/backup")).data;
  for (const area of ["threads", "memories", "restore", "all"]) {
    await assert.rejects(
      chat(
        repo,
        { text: "Remember that I enjoy tea" },
        () => {},
        AbortSignal.timeout(6000),
        async ({ emit }) => {
          const response =
            area === "restore"
              ? await owner("/api/restore", backup)
              : await owner("/api/clear/" + area, { confirm: area });
          assert.equal(response.status, 204);
          emit({ delta: "Late reply" });
          return { input: 4, output: 6 };
        },
      ),
      /Data changed/,
    );
    assert.equal(repo.owner.threads.length, 0);
    assert.equal(repo.owner.memories.length, 0);
  }
});
test("backup round trip over 12 MiB, reference validation and retention", async (t) => {
  const { owner, repo } = await setup(t);
  await repo.update((d) => {
    for (let i = 0; i < 53; i++)
      save(d, "knowledge", { title: "Note " + i, content: "x".repeat(240000) });
  });
  const backup = (await owner("/api/backup")).data;
  assert.ok(Buffer.byteLength(JSON.stringify(backup)) > 12 * 1024 * 1024);
  await repo.update((d) => {
    d.knowledge = [];
  });
  assert.equal((await owner("/api/restore", backup)).status, 204);
  assert.deepEqual(repo.owner.knowledge, backup.knowledge);
  backup.knowledge = [];
  backup.settings.contact = uid();
  assert.equal((await owner("/api/restore", backup)).status, 400);
  assert.equal(repo.owner.knowledge.length, 53);
  await repo.update((d) => {
    d.knowledge = [];
  });
  await owner("/api/chat", { text: "History" });
  repo.owner.threads[0].updated = "2000-01-01T00:00:00.000Z";
  repo.owner.settings.retention = 1;
  assert.equal((await owner("/api/backup")).data.threads.length, 0);
});
test("a failed two-file commit and restart recover both snapshots", async (t) => {
  const { repo, dir } = await setup(t);
  await repo.update((d) => {
    d.profile.name = "Before";
  });
  const before = structuredClone(repo.owner);
  const write = repo.write.bind(repo);
  let fail = true;
  repo.write = async (k, value) => {
    if (k === "private" && fail) {
      fail = false;
      throw Error("test write failed");
    }
    await write(k, value);
  };
  await assert.rejects(
    repo.transaction((d, p) => {
      d.profile.name = "After";
      p.key = "";
    }),
    /test write failed/,
  );
  assert.deepEqual(repo.owner, before);
  assert.equal(repo.private.key, fakeKey);
  await write("transaction", { owner: before, private: repo.private });
  await write("owner", { ...before, profile: { name: "Interrupted" } });
  const restarted = await new Repository(dir).open();
  assert.deepEqual(restarted.owner, before);
  assert.equal(restarted.private.key, fakeKey);
});
test("connection probes and invalid settings preserve the active key", async (t) => {
  const { repo, owner } = await setup(t, {
    listModels: async () => ["gemini-3.1-flash-lite"],
  });
  const key = "candidate-key-for-tests";
  assert.equal((await owner("/api/test", { key })).data.verified, true);
  assert.equal(repo.private.key, fakeKey);
  assert.equal(
    (await owner("/api/config", { settings: { model: "bad-model" }, key }))
      .status,
    400,
  );
  assert.equal(repo.private.key, fakeKey);
  const revision = repo.owner.configRevision;
  assert.equal(
    (
      await owner("/api/config", {
        settings: { model: "gemini-3.1-flash-lite" },
        key,
        revision,
      })
    ).status,
    204,
  );
  assert.equal(repo.private.key, key);
  assert.equal(
    (await owner("/api/config", { settings: { theme: "Light" }, revision }))
      .status,
    409,
  );
});
test("saved chat proposals can be reviewed and accepted only once", async (t) => {
  const { repo } = await setup(t);
  await chat(
    repo,
    { text: "Plan" },
    () => {},
    AbortSignal.timeout(5000),
    async ({ tools, emit }) => {
      tools.execute({ name: "propose_task", args: { title: "Book" } });
      emit({ delta: "Confirm first" });
      return { input: 2, output: 2 };
    },
  );
  const draft = repo.owner.threads[0].turns.at(-1).proposals[0];
  assert.equal(repo.owner.tasks.length, 0);
  const accept = () =>
    repo.update((d) =>
      save(d, "tasks", { title: "Book", proposalId: draft.id }),
    );
  await accept();
  await assert.rejects(accept(), /expired or already/);
  assert.equal(repo.owner.tasks.length, 1);
});
test("device requests survive unrelated writes and retry after restart", async (t) => {
  const { owner, repo, dir, device: sendDevice } = await setup(t);
  const invite = (
    await owner("/api/devices/pair", {
      title: "Pocket",
      permissions: { text: true },
    })
  ).data;
  const listen = async (app) => {
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    return "http://127.0.0.1:" + server.address().port + "/v1/";
  };
  const pair = (await sendDevice("/v1/pair", { code: invite.code })).data;
  const device = repo.private.devices.find((d) => d.id === pair.id);
  assert.ok(device);
  await chat(
    repo,
    { text: "First" },
    () => {},
    AbortSignal.timeout(5000),
    async ({ emit }) => {
      await repo.update(
        (d) => d.devices.push({ ...device, id: uid(), hash: "different" }),
        "private",
      );
      emit({ delta: "Reply" });
      return { input: 1, output: 1 };
    },
    device,
  );
  const body = { requestId: uid(), text: "Second" };
  const send = async (base) =>
    fetch(base + "requests", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + pair.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  let calls = 0;
  const generate = async ({ emit }) => {
    calls++;
    emit({ delta: "Stored" });
    return { input: 1, output: 1 };
  };
  const first = await listen(hardware(repo, generate).api);
  assert.equal((await send(first)).status, 202);
  for (let i = 0; i < 100 && repo.owner.threads.length !== 2; i++)
    await new Promise((r) => setTimeout(r, 15));
  assert.equal(repo.owner.threads.length, 2);
  const second = await listen(
    hardware(await new Repository(dir).open(), generate).api,
  );
  const response = await (await send(second)).json();
  assert.equal(response.text, "Stored");
  assert.equal(calls, 1);
});
