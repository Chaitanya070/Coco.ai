import { z } from "zod";
import { DateTime } from "luxon";
import { check, records } from "./schema.js";
import { excerpts } from "./excerpts.js";
import { prioritized } from "./daily.js";
import { rank, scoped } from "./memory.js";
const empty = z.strictObject({}),
  query = z.strictObject({ query: z.string().min(1).max(120) });
const proposal = z.strictObject({
  title: records.tasks.shape.title,
  due: records.tasks.shape.due,
  priority: records.tasks.shape.priority,
});
export function registry(db, context, access, emit) {
  const { opts: r, trace, data } = context,
    defs = [];
  function add(
    name,
    description,
    permission,
    input,
    handler,
    confirmation = false,
  ) {
    const schema = z.toJSONSchema(input);
    delete schema.$schema;
    if (schema.properties.due) {
      schema.properties.due = {
        type: "string",
        description: "Local YYYY-MM-DDTHH:mm. Empty only for undated tasks.",
      };
      schema.required =
        name === "propose_reminder" ? ["title", "due"] : ["title"];
    }
    defs.push({
      name,
      permission,
      confirmation,
      input,
      output:
        {
          calculate: z.number(),
          search_memories: z.array(z.string()),
          search_knowledge: z.array(z.tuple([z.string(), z.string()])),
          list_tasks: z.array(
            z.tuple([z.string(), z.string(), z.string(), z.string()]),
          ),
          get_project: z.record(z.string(), z.string()),
        }[name] || z.string(),
      handler,
      definition: { name, description, parametersJsonSchema: schema },
    });
  }
  add("get_time", "Current local time", "clock", empty, () =>
    DateTime.now().setZone(db.settings.zone).toISO(),
  );
  add(
    "calculate",
    "Calculate two numbers",
    "calculator",
    z.strictObject({
      a: z.number(),
      b: z.number(),
      op: z.enum(["add", "subtract", "multiply", "divide"]),
    }),
    ({ a, b, op }) => {
      let n = { add: a + b, subtract: a - b, multiply: a * b, divide: a / b }[
        op
      ];
      check(Number.isFinite(n));
      return n;
    },
  );
  if (!r.temporary) {
    if (r.memory && db.settings.memory)
      add(
        "search_memories",
        "Find relevant approved memories",
        "memory",
        query,
        ({ query }) =>
          rank(db, query, r)
            .filter((x) => !trace.memories.some((m) => m.id === x.id))
            .slice(
              0,
              Math.min(
                2,
                Math.max(0, db.settings.limit - trace.memories.length),
              ),
            )
            .map(({ id, item, reasons, score }) => {
              trace.revisions[id] = item.updated;
              if (!trace.memories.some((m) => m.id === id))
                trace.memories.push({
                  id,
                  reasons: [...reasons, "Tool search"],
                  score,
                });
              return item.content.slice(0, 400);
            }),
      );
    if (data.project)
      add(
        "get_project",
        "Read active project",
        "projects",
        empty,
        () => data.project,
      );
    if (!access) {
      add(
        "list_tasks",
        "List open tasks in current workspace",
        "tasks",
        empty,
        () =>
          prioritized(
            db,
            db.tasks.filter((t) => scoped(t, r.project, r.cross)),
          )
            .slice(0, 12)
            .map((t) => {
              if (!trace.tasks.includes(t.id)) trace.tasks.push(t.id);
              trace.revisions[t.id] = t.updated;
              return [t.title, t.due, t.kind, t.priority];
            }),
      );
      if (db.settings.knowledge)
        add(
          "search_knowledge",
          "Look up local notes",
          "knowledge",
          query,
          ({ query }) =>
            excerpts(db, query, r, 500)
              .slice(0, 2)
              .map((d) => {
                if (!trace.documents.includes(d.id)) trace.documents.push(d.id);
                trace.revisions[d.id] = d.updated;
                return [d.title, d.text];
              }),
        );
      for (const kind of ["Task", "Reminder"])
        add(
          "propose_" + kind.toLowerCase(),
          "Propose a " +
            kind +
            " for owner confirmation. Use local YYYY-MM-DDTHH:mm for due.",
          "propose",
          proposal,
          (item) => {
            check(kind === "Task" || item.due);
            emit({ proposal: { ...item, kind, project: r.project } });
            return "Awaiting owner confirmation";
          },
          true,
        );
    }
  }
  return {
    definitions: defs.map((d) => d.definition),
    execute(call) {
      const tool = defs.find((d) => d.name === call.name);
      check(tool, "Tool unavailable", 403);
      trace.tools.push(tool.name);
      return tool.output.parse(tool.handler(tool.input.parse(call.args || {})));
    },
  };
}
