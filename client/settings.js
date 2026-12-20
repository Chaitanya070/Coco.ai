import {
  db,
  state as v,
  actions as a,
  api,
  sync,
  config,
  $,
  $$,
  h,
  icon,
  button as b,
  ib,
  draw,
  popup,
  close,
  toast,
  empty,
  options,
  field,
  form,
  submit,
  pick,
  download,
  confirmAction,
  heading,
  title,
  values,
} from "./ui.js";
import { traits } from "./workspace.js";
const tabs = [
  "General",
  "AI connection",
  "Personality",
  "Memory",
  "Daily",
  "Appearance",
  "Voice",
  "Privacy",
  "Devices",
  "Developer",
];
const sections = {
  General: ["assistant", "language", "zone", "greeting", "start", "enter"],
  "AI connection": [
    "model",
    "advanced",
    "fallback",
    "timeout",
    "output",
    "budget",
    "temperature",
    "topP",
    "stream",
    "inputRate",
    "outputRate",
  ],
  Personality: [
    "mode",
    "instructions",
    "tone",
    "length",
    "language",
    "proactive",
  ],
  Memory: ["memory", "suggest", "sensitive", "limit", "memoryDays", "cross"],
  Daily: [
    "proactive",
    "neglect",
    "notifications",
    "routines",
    "morning",
    "evening",
  ],
  Appearance: [
    "theme",
    "background",
    "accent",
    "font",
    "size",
    "radius",
    "compact",
    "motion",
    "collapsed",
    "orb",
  ],
  Voice: ["voice", "speech", "locale", "speed", "pitch", "playback", "mute"],
  Privacy: ["autoLock", "temporary", "retention", "knowledge"],
  Developer: ["debug"],
};
const labels = {
  assistant: "Assistant name",
  zone: "IANA time zone",
  start: "Startup page",
  greeting: "Custom greeting",
  enter: "Enter to send · Shift + Enter for a new line",
  model: "Preferred fast model",
  advanced: "Advanced model",
  fallback: "Optional fallback · select manually in chat",
  timeout: "Timeout in seconds",
  output: "Max output tokens",
  budget: "Approximate input token budget",
  inputRate: "Estimated USD per million input tokens",
  outputRate: "Estimated USD per million output tokens",
  mode: "Active personality",
  instructions: "Custom instructions",
  length: "Response length",
  memory: "Enable memory",
  suggest: "Suggest memories for approval",
  sensitive: "Allow sensitive approved memories",
  limit: "Maximum retrieved memories",
  memoryDays: "Expire memories after days · 0 keeps indefinitely",
  cross: "Allow cross-project retrieval",
  proactive: "Allow proactive suggestions",
  neglect: "Days without a milestone update",
  notifications: "Reminder alerts while COCO is open",
  routines: "Show daily prompts while the app is open",
  morning: "Morning briefing",
  evening: "Evening review",
  motion: "Enable animations",
  compact: "Compact layout",
  collapsed: "Collapse sidebar",
  orb: "Orb style",
  voice: "Enable voice input and output",
  speech: "Preferred voice",
  locale: "Speech language code",
  playback: "Read replies automatically",
  mute: "Mute playback",
  autoLock: "Lock after minutes without activity · 0 disables timeout",
  temporary: "Start new personal chats in temporary mode",
  retention: "Chat retention in days · 0 keeps indefinitely",
  knowledge: "Send matching knowledge excerpts to Gemini",
  debug: "Show recent request statistics",
  background: "Custom theme background",
};
const constraints = {
  autoLock: "0 1440",
  timeout: "10 300",
  output: "256 32768",
  budget: "2048 50000",
  inputRate: "0 999 .001",
  outputRate: "0 999 .001",
  temperature: "0 2 .01",
  topP: ".01 1 .01",
  limit: "1 25",
  memoryDays: "0 3650",
  retention: "0 3650",
  neglect: "1 180",
  size: "14 20",
  radius: "6 28",
  pitch: ".1 2 .1",
  speed: ".5 2 .1",
};
function fields(keys) {
  const s = db.settings;
  const types = {
    start: [
      "Overview",
      "Daily Intelligence",
      "Conversations",
      "Projects",
      "Tasks",
    ],
    mode: [
      ...Object.keys(db.modes),
      ...db.personas.map((p) => [p.id, p.title]),
    ],
    theme: ["AMOLED", "Dark", "Light", "Custom"],
    font: ["Inter", "Space Grotesk", "System"],
    orb: ["Aurora", "Ice", "Violet"],
    speech: [
      ["", "Browser default"],
      ...(window.speechSynthesis?.getVoices() || []).map((v) => v.name),
    ],
    morning: "time",
    evening: "time",
    accent: "color",
    background: "color",
    instructions: "area",
  };
  return keys
    .map((k) => {
      let extra = "";
      if (constraints[k]) {
        const [min, max, step = 1] = constraints[k].split(" ");
        extra = 'min="' + min + '" max="' + max + '" step="' + step + '"';
      }
      if (["model", "advanced", "fallback"].includes(k))
        extra = 'list="models"';
      if (
        ["temperature", "topP"].includes(k) &&
        !db.registry.find((m) => m.name === s.model)?.sampling
      )
        return "";
      return field(
        k,
        labels[k] || title(k),
        types[k] ||
          (typeof s[k] === "boolean"
            ? "check"
            : typeof s[k] === "number"
              ? "number"
              : "text"),
        s[k],
        extra,
      );
    })
    .join("");
}
function keyControls() {
  return (
    '<p class="keyState">Google Gemini · ' +
    h(db.key) +
    "</p>" +
    field(
      "apiKey",
      "Replace local API key",
      "password",
      "",
      'autocomplete="off" placeholder="Enter a new key"',
    ) +
    '<div class="row wrap">' +
    b("key", "lock", "Save key", "soft") +
    b("testKey", "zap", "Test connection") +
    '<span class="removeKey" ' +
    (db.key === "Saved locally" ? "" : "hidden") +
    ">" +
    ib("removeKey", "trash-2", "Remove key") +
    "</span>" +
    '</div><p>Testing does not save changes. Save after verifying. This sends a short request to the selected model. This uses Gemini quota.</p><p class="keyResult" role="status"></p><datalist id="models">' +
    options(db.registry.map((m) => m.name)) +
    "</datalist>"
  );
}
function developer() {
  const usage = db.usage;
  return (
    "<p>COCO 1.0 · Gemini · " +
    h(db.key) +
    "</p><p>" +
    db.threads.length +
    " conversations · " +
    db.memories.length +
    " memories · " +
    Math.round(JSON.stringify(db).length / 1024) +
    " KB loaded</p><p>Last " +
    usage.length +
    " successful saved requests · " +
    usage.reduce((n, u) => n + u.input + u.output, 0) +
    " tokens · " +
    (usage.some((u) => u.cost !== null)
      ? "$" +
        usage.reduce((n, u) => n + (u.cost || 0), 0).toFixed(5) +
        " estimated with configured rates. Excludes temporary chats and connection checks"
      : "No pricing supplied") +
    ". Estimates are not provider bills.</p>" +
    db.registry
      .map(
        (m) =>
          "<p>" +
          h(m.name) +
          " · " +
          [
            m.media ? "media" : "text",
            m.tools ? "tools" : "",
            m.sampling ? "sampling" : "",
          ]
            .filter(Boolean)
            .join(", ") +
          "</p>",
      )
      .join("") +
    (db.settings.debug
      ? usage
          .slice(0, 15)
          .map(
            (u) =>
              "<small>" +
              h(
                u.at +
                  " · " +
                  u.model +
                  " · " +
                  u.input +
                  " in · " +
                  u.output +
                  " out",
              ) +
              "</small><br>",
          )
          .join("")
      : "")
  );
}
function extras(tab) {
  switch (tab) {
    case "General":
      return (
        b("go:Personal Profile", "user-round", "Owner profile", "soft") +
        b("wizard:0", "sparkles", "Guided setup")
      );
    case "AI connection":
      return (
        keyControls() +
        "<p>Only your message, selected attachments and permitted context go to Gemini. Estimated rates are stored separately for each preferred model. Model support is estimated from the model family. Check availability with Test connection.</p>"
      );
    case "Personality":
      return (
        "<p>Built-in modes share these traits. Create a custom persona for independent settings.</p>" +
        traits(db.settings) +
        b("edit:personas", "plus", "New persona", "soft") +
        db.personas
          .map(
            (p) =>
              '<div class="row">' +
              b("edit:personas:" + p.id, "pencil", p.title) +
              ib("duplicate:" + p.id, "copy", "Duplicate") +
              ib("exportPersona:" + p.id, "download", "Export") +
              "</div>",
          )
          .join("")
      );
    case "Memory":
      return (
        "<p>New suggestions and imports always need your approval.</p>" +
        b("go:Memory Vault", "brain", "Open Memory Vault", "soft")
      );
    case "Daily":
      return (
        "<p>Keep this tab and local server running for alerts. COCO shows reminders here even when desktop notifications are unavailable. Sleeping tabs can delay delivery.</p><h3>Briefing sections</h3>" +
        [
          "Reminders",
          "Projects",
          "Tasks",
          "Deadlines",
          "Priorities",
          "Conflicts",
        ]
          .map((k) =>
            field("brief" + k, k, "check", db.settings.brief.includes(k)),
          )
          .join("")
      );
    case "Privacy":
      return (
        b(
          "setLock",
          "lock",
          db.locked ? "Change or disable app lock" : "Enable app lock",
          "soft",
        ) +
        '<p>Backups contain private records, excluding API keys and device credentials. Attachments are sent once and discarded. Temporary chats still use Gemini.</p><div class="row wrap">' +
        b("backup", "download", "Backup") +
        b("restore", "upload", "Restore") +
        b("clear:threads", "", "Delete history", "danger") +
        b("clear:memories", "", "Clear vault", "danger") +
        b("clear:all", "", "Factory reset", "danger") +
        "</div>"
      );
    case "Developer":
      return (
        developer() +
        (db.settings.debug
          ? "<h3>Recent requests</h3>" +
            db.diagnostics
              .map(
                (d) =>
                  "<p>" +
                  h(d.at) +
                  " · " +
                  h(d.status) +
                  " · " +
                  d.ms +
                  " ms</p>",
              )
              .join("")
          : "")
      );
    case "Voice":
      return (
        "<p>Speech recognition " +
        (window.SpeechRecognition || window.webkitSpeechRecognition
          ? "available"
          : "unavailable") +
        ". Your browser may process speech externally.</p>"
      );
    default:
      return "";
  }
}
export function settingsPage() {
  return (
    heading("Settings", "Personalize your intelligence system.") +
    '<div class="settings"><div class="tabs">' +
    tabs
      .map((t) => b("tab:" + t, "", t, t === v.tab ? "active" : ""))
      .join("") +
    "</div><section><h2>" +
    v.tab +
    "</h2>" +
    (v.tab === "Devices"
      ? '<div id="devices">' +
        (db.hardware
          ? "Loading devices…"
          : "Hardware access is off. Configure the dedicated HTTPS listener in .env using DEVICE.md, then restart COCO.") +
        "</div>"
      : form(extras(v.tab) + fields(sections[v.tab]), "Save changes")) +
    "</section></div>"
  );
}
async function apply(data) {
  const key = data.apiKey || undefined;
  delete data.apiKey;
  if ("briefTasks" in data) {
    data.brief = [];
    for (const k of Object.keys(data))
      if (k.startsWith("brief") && k !== "brief") {
        if (data[k]) data.brief.push(k.slice(5));
        delete data[k];
      }
  }
  if (
    data.notifications &&
    !db.settings.notifications &&
    window.Notification?.permission === "default"
  ) {
    try {
      await Notification.requestPermission();
    } catch {
      /* In-app alerts remain available. */
    }
  }
  if (data.model) v.model = "";
  if (data.mode) v.mode = "";
  await config(data, undefined, key);
  toast(
    data.notifications && window.Notification?.permission !== "granted"
      ? "Saved. Reminder alerts will appear in COCO only."
      : "Settings saved",
  );
}
export function bindSettings() {
  if (v.tab === "Devices") {
    if (db.hardware) devices().catch((e) => toast(e.message));
    return;
  }
  submit(apply);
  if (v.tab === "AI connection") {
    const model = $("[name=model]");
    model.onchange = () => {
      const m = db.registry.find((x) => x.name === model.value);
      for (const field of ["inputRate", "outputRate"])
        $("[name=" + field + "]").value =
          db.settings.prices[model.value]?.[field] ?? 0;
      for (const field of ["temperature", "topP"]) {
        const control = $("[name=" + field + "]");
        if (control) control.disabled = !m?.sampling;
      }
    };
  }
  if (v.tab === "Voice" && window.speechSynthesis) {
    const select = $("[name=speech]");
    const refresh = () => {
      if (!select?.isConnected) {
        speechSynthesis.removeEventListener("voiceschanged", refresh);
        return;
      }
      select.innerHTML = options(
        [
          ["", "Browser default"],
          ...speechSynthesis.getVoices().map((v) => v.name),
        ],
        select.value || db.settings.speech,
      );
    };
    speechSynthesis.addEventListener("voiceschanged", refresh);
  }
  if (v.tab === "Appearance")
    $("#editor").oninput = (e) =>
      a.theme({ ...db.settings, ...values(e.currentTarget) });
  $(".tabs .active")?.scrollIntoView({ block: "nearest", inline: "center" });
}
a.tab = (t) => {
  v.tab = t;
  a.render();
};
a.connection = () => {
  v.tab = "AI connection";
  a.go("Settings");
};
a.dailySettings = () => {
  v.tab = "Daily";
  a.go("Settings");
};
a.duplicate = (id) => {
  const p = db.personas.find((x) => x.id === id);
  a.edit("personas", "", { ...p, title: p.title + " copy" });
};
a.exportPersona = (id) =>
  download(
    "persona.json",
    db.personas.find((x) => x.id === id),
  );
a.key = async () => {
  const input = $("[name=apiKey]");
  if (!input.value.trim()) throw Error("Enter a key first.");
  await api("key", { key: input.value.trim() });
  input.value = "";
  await sync(false);
  if (!input.isConnected) return;
  $(".keyState").textContent = "Google Gemini · " + db.key;
  $(".removeKey").hidden = false;
  $(".keyResult").textContent = "Key saved locally. Test the connection.";
};
a.removeKey = () =>
  confirmAction(
    "Remove saved key?",
    "Any key in .env will still be available.",
    async () => {
      await api("key", { key: "" });
      await sync();
    },
  );
a.testKey = async () => {
  const button = $('[data-act="testKey"]');
  const result = $(".keyResult");
  const selected = $("[name=model]").value.trim();
  if (!selected) throw Error("Enter a preferred model to test.");
  button.disabled = true;
  try {
    const key = $("[name=apiKey]").value.trim() || undefined;
    result.textContent = "Waiting for a reply from " + selected + "…";
    const { models, model, verified, error } = await api("test", {
      model: selected,
      key,
    });
    if (!result.isConnected) return;
    result.classList.toggle("error", !verified);
    result.textContent = verified
      ? "Verified · " +
        model +
        " replied." +
        (key ? " Save changes to keep the key." : "") +
        (model !== db.settings.model ? " Save changes to use this model." : "")
      : "Google listed models, but " + model + " could not reply. " + error;
    $("#models").innerHTML = options(models);
    await sync(false);
  } catch (e) {
    result.classList.add("error");
    result.textContent = e.message;
  } finally {
    button.disabled = false;
  }
};
a.setLock = () => {
  popup(
    "Application lock",
    form(
      "<p>Unlock with a passphrase on each new browser session or after a server restart. Local files remain accessible to your Windows account. " +
        (db.locked
          ? "Leave the new passphrase blank to disable the lock."
          : "") +
        "</p>" +
        (db.locked
          ? field("current", "Current passphrase", "password", "", "required")
          : "") +
        field(
          "password",
          "New passphrase · 10 or more characters",
          "password",
          "",
          db.locked ? "" : "required",
        ) +
        field("repeat", "Repeat passphrase", "password"),
    ),
  );
  submit(async ({ password, current, repeat }) => {
    if (password !== repeat) throw Error("Passphrases differ");
    await api("lock/config", { password, current });
    close();
    await sync();
  });
};
a.backup = async () => download("coco-backup.json", await api("backup"));
a.restore = () =>
  pick(".json", async (file) => {
    if (file.size > 64 * 1024 * 1024) throw Error("Restore limit is 64 MiB.");
    const data = JSON.parse(await file.text());
    confirmAction(
      "Restore backup?",
      "Replace " +
        db.threads.length +
        " chats and " +
        db.memories.length +
        " memories with " +
        (data.threads?.length ?? 0) +
        " chats and " +
        (data.memories?.length ?? 0) +
        " memories? Settings and other records will also be replaced. Devices remain paired. Download a backup first to allow rollback.",
      async () => {
        await api("restore", data);
        a.resetLocal("all");
        location.reload();
      },
      "Restore",
    );
    $("dialog footer").prepend(
      Object.assign(document.createElement("button"), {
        type: "button",
        textContent: "Backup current records",
        onclick: () => a.backup().catch((e) => toast(e.message)),
      }),
    );
  });
a.clear = (kind) =>
  confirmAction(
    "Clear " + (kind === "all" ? "all data" : kind) + "?",
    kind === "memories"
      ? "Original conversations may still contain the same information."
      : kind === "all"
        ? "This removes all owner records, the app lock, locally stored key and paired devices. Environment settings and exported files stay on disk."
        : "This permanently deletes the selected local data.",
    async () => {
      await api("clear/" + kind, { confirm: kind });
      a.resetLocal(kind);
      if (kind === "all") location.reload();
      else await sync();
    },
  );
a.wizard = (step) => {
  const n = +step === 0 ? db.settings.setupStep : +step,
    keys = [
      ["model"],
      [],
      ["mode", "tone", "length"],
      ["memory", "suggest", "retention"],
      sections.Appearance,
    ][n];
  const profile =
    n === 1
      ? ["name", "fullName", "pronouns", "languages", "profession", "interests"]
      : n === 2
        ? ["communication", "shortTermGoals", "address"]
        : [];
  popup(
    n +
      1 +
      " / 5 · " +
      [
        "AI connection",
        "Your profile",
        "Personalization",
        "Privacy",
        "Appearance",
      ][n],
    form(
      (n === 0
        ? keyControls()
        : n === 3
          ? "<p>Gemini receives messages, selected files and permitted context. Memory approval is always required.</p>"
          : "") +
        profile
          .map((k) =>
            field(
              "p_" + k,
              k === "address" ? "Preferred form of address" : title(k),
              "text",
              db.profile[k],
            ),
          )
          .join("") +
        fields(n === 1 ? ["language", "zone"] : keys),
      n === 4 ? "Finish" : "Next",
      b("close", "", "Resume later"),
    ),
  );
  submit(async (data) => {
    delete data.apiKey;
    const p = {};
    for (const k of profile) {
      p[k] = data["p_" + k];
      delete data["p_" + k];
    }
    if (n === 4) data.setup = true;
    data.setupStep = (n + 1) % 5;
    await config(
      data,
      p,
      n === 0 ? $("[name=apiKey]").value.trim() || undefined : undefined,
    );
    if (n < 4) a.wizard(n + 1);
    else {
      close();
      a.go("Overview");
    }
  });
};
const scopes = [
  "text",
  "audio",
  "memory",
  "profile",
  "projects",
  "notifications",
];
async function devices() {
  const items = await api("devices");
  if (!$("#devices")) return;
  $("#devices").innerHTML =
    b("pair", "plus", "Pair ESP32", "primary") +
    items
      .map(
        (d) =>
          '<div class="item">' +
          b("device:" + d.id, "cpu", d.title) +
          "<small>" +
          h(d.lastSeen || "Not seen this session") +
          "</small>" +
          ib("revoke:" + d.id, "trash-2", "Revoke") +
          "</div>",
      )
      .join("");
  draw();
  a.device = (id) => deviceForm(items.find((d) => d.id === id));
}
a.pair = () => deviceForm();
function deviceForm(d) {
  popup(
    d?.title || "Pair hardware",
    form(
      (d ? "" : field("title", "Device name", "text", "Pocket", "required")) +
        scopes
          .map((k) =>
            field(k, title(k), "check", d ? d.permissions[k] : k === "text"),
          )
          .join(""),
      d ? "Save permissions" : "Create one-time code",
    ),
  );
  submit(async (data) => {
    const title = data.title;
    delete data.title;
    if (d) {
      await api("devices/" + d.id, data, "PATCH");
      close();
      await devices();
    } else {
      const r = await api("devices/pair", { title, permissions: data });
      popup(
        "Pair within two minutes",
        "<p>Enter this code through the device’s trusted setup interface.</p><code>" +
          h(r.code) +
          "</code><footer>" +
          b("paired", "", "Done", "primary") +
          "</footer>",
      );
    }
  });
}
a.paired = () => {
  close();
  return devices();
};
a.revoke = (id) =>
  confirmAction(
    "Revoke access?",
    "This device will need a new pairing code.",
    async () => {
      await api("devices/" + id, undefined, "DELETE");
      await devices();
    },
    "Revoke",
  );
