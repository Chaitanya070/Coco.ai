import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../server/schema.js";
import { generate } from "../server/gemini.js";
import { registry } from "../server/tools.js";
import { buildContext } from "../server/context.js";

test("SDK retries a busy endpoint once on the same model, without duplicating output", async (t) => {
  const db = state.parse({});
  const context = buildContext(db, { text: "Ping", files: [] });
  const calls = [],
    events = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(String(url));
    if (calls.length === 1)
      return Response.json(
        { error: { code: 503, message: "busy", status: "UNAVAILABLE" } },
        { status: 503 },
      );
    const payload = {
      candidates: [{ content: { role: "model", parts: [{ text: "OK" }] } }],
    };
    return new Response("data: " + JSON.stringify(payload) + "\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    });
  });
  await generate({
    apiKey: "test-fixture",
    context,
    settings: db.settings,
    tools: registry(db, context, null, () => {}),
    emit: (e) => events.push(e),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
  assert.deepEqual(events, [{ delta: "OK" }]);
});

test("official SDK handles SSE, tool round trip and token metadata against a local fetch fixture", async (t) => {
  const db = state.parse({}),
    context = buildContext(db, { text: "Calculate", files: [], memory: true });
  const tools = registry(db, context, null, () => {});
  const bodies = [],
    events = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    bodies.push(JSON.parse(init.body));
    const payload = {
      candidates: [
        {
          content: {
            role: "model",
            parts:
              bodies.length === 1
                ? [
                    {
                      functionCall: {
                        name: "calculate",
                        args: { a: 1, b: 2, op: "add" },
                      },
                    },
                  ]
                : [{ text: "Three" }],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 1 },
    };
    return new Response("data: " + JSON.stringify(payload) + "\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    });
  });
  const usage = await generate({
    apiKey: "test-fixture",
    context,
    settings: db.settings,
    tools,
    emit: (e) => events.push(e),
    signal: new AbortController().signal,
  });
  assert.equal(bodies.length, 2);
  assert.ok(bodies[0].tools[0].functionDeclarations.length);
  assert.equal(
    bodies[1].contents.at(-1).parts[0].functionResponse.response.result,
    3,
  );
  assert.deepEqual(events, [{ delta: "Three" }]);
  assert.deepEqual(usage, { input: 40, output: 2 });
});
test("structured communication replies use a constrained schema and suppress tools", async (t) => {
  const d = state.parse({}),
    context = buildContext(d, { text: "Draft replies", files: [] });
  context.replies = true;
  const events = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.tools, undefined);
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    const payload = {
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ text: JSON.stringify(["One", "Two", "Three"]) }],
          },
        },
      ],
    };
    return new Response("data: " + JSON.stringify(payload) + "\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    });
  });
  await generate({
    apiKey: "test-fixture",
    context,
    settings: d.settings,
    tools: { definitions: [] },
    emit: (e) => events.push(e),
    signal: new AbortController().signal,
  });
  assert.match(events[0].delta, /Option 3/);
});
