import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { check } from "./schema.js";
export const defaults = [
  "gemini-3.1-flash-lite",
  "gemini-3.6-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
];
export function capabilities(model) {
  const general =
    /^gemini-(?:2\.5|3(?:\.\d+)?|4(?:\.\d+)?)-(?:flash|pro)/.test(model) &&
    !/(image|tts|live|audio|robotics|computer-use|embedding|customtools)/.test(
      model,
    );
  return {
    media: general,
    tools: general,
    sampling: general && !/^gemini-[34]/.test(model),
  };
}
export async function discover(apiKey) {
  check(apiKey, "Connect Gemini in Settings first.", 428);
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 15000 } });
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  const models = [];
  for await (const m of pager) {
    const name = m.name?.replace(/^models\//, "");
    if (
      name &&
      capabilities(name).media &&
      (!m.supportedActions || m.supportedActions.includes("generateContent"))
    )
      models.push(name);
  }
  return [...new Set(models)];
}
export async function generate({
  apiKey,
  context,
  settings: s,
  tools,
  emit,
  signal,
}) {
  // Retry only transient HTTP failures before a stream opens. Never replay
  // partial replies or change the model to work around a busy endpoint.
  const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        retryOptions: {
          attempts: 2,
          initialDelay: 1,
          maxDelay: 2,
          httpStatusCodes: [502, 503, 504],
        },
      },
    }),
    { system, contents, trace } = context,
    model = trace.model,
    cap = capabilities(model);
  const config = {
    systemInstruction: system,
    abortSignal: signal,
    maxOutputTokens: s.output,
    ...(cap.sampling && { temperature: s.temperature, topP: s.topP }),
    ...(cap.tools && { tools: [{ functionDeclarations: tools.definitions }] }),
  };
  if (context.replies && cap.tools) {
    delete config.tools;
    config.responseMimeType = "application/json";
    config.responseJsonSchema = {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: {
        type: "string",
        description: "One distinct, natural reply in plain text",
      },
    };
  }
  let input = 0,
    output = 0;
  for (let round = 0; round < 3; round++) {
    if (round === 2) delete config.tools;
    const params = { model, contents, config };
    const stream = s.stream
      ? await ai.models.generateContentStream(params)
      : [await ai.models.generateContent(params)];
    const parts = [];
    let reason;
    let usage;
    for await (const chunk of stream) {
      signal.throwIfAborted();
      reason = chunk.candidates?.[0]?.finishReason || reason;
      for (const part of chunk.candidates?.[0]?.content?.parts || []) {
        parts.push(part);
        if (!config.responseJsonSchema && part.text && !part.thought)
          emit({ delta: part.text });
      }
      usage = chunk.usageMetadata || usage;
    }
    if (reason && reason !== "STOP")
      check(
        false,
        reason === "MAX_TOKENS"
          ? "Reply truncated at the token limit. Increase max output or request a shorter reply."
          : "Gemini stopped before completing the reply. Revise your request.",
        422,
      );
    input += usage?.promptTokenCount || 0;
    output +=
      (usage?.candidatesTokenCount || 0) + (usage?.thoughtsTokenCount || 0);
    if (config.responseJsonSchema) {
      const raw = parts
        .filter((p) => !p.thought && p.text)
        .map((p) => p.text)
        .join("");
      let choices;
      try {
        choices = z
          .array(z.string().trim().min(1))
          .length(3)
          .parse(JSON.parse(raw));
      } catch {
        check(false, "Could not produce three replies. Please retry.", 502);
      }
      emit({
        delta: choices
          .map((c, i) => "**Option " + (i + 1) + "**\n\n" + c)
          .join("\n\n"),
      });
    }
    const calls = parts.filter((p) => p.functionCall);
    if (!calls.length) break;
    check(calls.length <= 5, "Too many tool requests.");
    contents.push(
      { role: "model", parts },
      {
        role: "user",
        parts: calls.map(({ functionCall: c }) => ({
          functionResponse: {
            id: c.id,
            name: c.name,
            response: { result: tools.execute(c) },
          },
        })),
      },
    );
  }
  return { input, output };
}
export function safeError(e) {
  if (e.public) return e.message;
  if (e.name === "ZodError")
    return (
      "Invalid data · " +
      (e.issues?.[0]?.path
        ?.map((k) => String(k).replace(/[^a-z0-9_]/gi, ""))
        .join(" · ") || "data") +
      ". Check the format, allowed length and required fields."
    );
  if (e.type === "entity.too.large") return "Request too large.";
  if (e.type === "entity.parse.failed") return "Invalid JSON.";
  if (e.name === "TimeoutError" || e.name === "AbortError")
    return "Request interrupted or timed out. Retry or choose another model.";
  if (/API_KEY_INVALID|API key not valid|API_KEY_EXPIRED/i.test(e.message))
    return "Google rejected the API key. Replace it in AI connection.";
  if (/reported as leaked|key has been blocked/i.test(e.message))
    return "Google has blocked this key. Create a replacement in Google AI Studio.";
  if (e.name === "TypeError" && e.message === "fetch failed")
    return "COCO could not reach Gemini. Check the server’s internet connection.";
  return (
    {
      400: "Gemini rejected the request. Check the key, model and input.",
      401: "Check your Gemini key.",
      403: "Gemini access denied. Check your key and model.",
      404: "Model unavailable. Choose another model.",
      429: "Gemini rate or quota limit reached. Wait before retrying or check the project quota.",
      502: "Gemini gateway error (502). Retry or choose another model.",
      503: "Gemini is busy (503). Retry or choose another model.",
      504: "Gemini timed out (504). Retry or choose another model.",
    }[e.status] || "Request failed. Check the connection and local storage."
  );
}
