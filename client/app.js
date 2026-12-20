import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/space-grotesk/wght.css";
import "highlight.js/styles/github-dark.css";
import "katex/dist/katex.min.css";
import "./style.css";
import { DateTime } from "luxon";
import {
  db,
  state as v,
  actions as a,
  api,
  sync,
  $,
  $$,
  h,
  icon,
  button as b,
  ib,
  draw,
  popup,
  close,
  modal,
  toast,
  empty,
  form,
  field,
  submit,
} from "./ui.js";
import { chatPage, bindChat, inspector, stopVoice, leaveChat } from "./chat.js";
import { workspace, bindWorkspace } from "./workspace.js";
import { settingsPage, bindSettings } from "./settings.js";
const pages = {
  Overview: "layout-grid",
  Conversations: "messages-square",
  "Daily Intelligence": "sunrise",
  "Memory Vault": "brain",
  Projects: "folder",
  Tasks: "square-check-big",
  "Knowledge Base": "book-open",
  Communication: "message-circle",
  "Voice Mode": "audio-lines",
};
const symbols = {
  ...pages,
  Settings: "settings",
  "Personal Profile": "user-round",
  Chat: "message-square",
};
const labels = { Tasks: "Tasks & Reminders" };
const current = () => db.threads.find((t) => t.id === v.thread);
const recent = () =>
  db.threads
    .filter((t) => !t.archived)
    .sort((x, y) => Number(y.pinned) - Number(x.pinned))
    .slice(0, 5);
const mobile = () => matchMedia("(max-width: 900px)").matches;
function sidebar() {
  const name = db.profile.name || "Owner";
  const previousScroll = $("#sidebar nav")?.scrollTop || 0;
  $("#sidebar").innerHTML =
    '<div class="brand"><img alt="" src="/icon.svg"><strong>' +
    h(db.settings.assistant) +
    "</strong>" +
    ib("sidebar", "panel-left", "Toggle sidebar") +
    '</div><button class="new" data-act="new" title="New conversation"><i data-lucide="plus"></i><span>New chat</span><kbd>Ctrl I</kbd></button><nav>' +
    Object.entries(pages)
      .map(([k, s]) =>
        b("go:" + k, s, labels[k] || k, v.page === k ? "active" : ""),
      )
      .join("") +
    '<div class="recent"><div class="spread"><small>Recent</small>' +
    ib("palette", "search", "Search conversations") +
    "</div>" +
    (recent()
      .map((t) =>
        b(
          "thread:" + t.id,
          t.pinned ? "pin" : "message-square",
          t.title,
          t.id === v.thread ? "active" : "",
        ),
      )
      .join("") || "<p>Your chats will appear here</p>") +
    '</div></nav><div class="bottom">' +
    (!db.settings.setup && db.key === "Not connected"
      ? b("wizard:0", "sparkles", "Set up COCO")
      : "") +
    (db.locked ? b("lock", "lock", "Lock COCO") : "") +
    b(
      "go:Settings",
      "settings",
      "Settings",
      v.page === "Settings" ? "active" : "",
    ) +
    '<button class="owner" data-act="go:Personal Profile" title="Personal profile"><span class="avatar">' +
    h(name[0].toUpperCase()) +
    "</span><span>" +
    h(name) +
    "<small>Personal profile</small></span>" +
    icon("chevron-right") +
    "</button></div>";
  const nav = $("#sidebar nav");
  nav.scrollTop = previousScroll;
  const selected = nav.querySelector(".active");
  if (selected) {
    selected.setAttribute("aria-current", "page");
    const rect = selected.getBoundingClientRect(),
      bounds = nav.getBoundingClientRect();
    if (rect.top < bounds.top) nav.scrollTop += rect.top - bounds.top;
    if (rect.bottom > bounds.bottom)
      nav.scrollTop += rect.bottom - bounds.bottom;
  }
}
function top() {
  const page =
    v.page === "Chat"
      ? current()?.title || (v.temp ? "Temporary chat" : "New chat")
      : labels[v.page] || v.page;
  $("#bar").innerHTML =
    '<div class="row">' +
    ib("sidebar", mobile() ? "menu" : "panel-left", "Open navigation") +
    "<strong>" +
    h(page) +
    '</strong></div><div class="row">' +
    (["Chat", "Voice Mode"].includes(v.page) && !v.busy && !v.temp && current()
      ? ib("threadOptions:" + v.thread, "ellipsis", "Conversation options")
      : "") +
    '<button class="search" data-act="palette" title="Command palette">' +
    icon("search") +
    '<span>Search</span><kbd>Ctrl K</kbd></button><span class="line"></span>' +
    ib("inspect", "panel-right", "Context inspector") +
    "</div>";
}
function luminance(color) {
  return [1, 3, 5].reduce((sum, i, n) => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;
    return (
      sum +
      [0.2126, 0.7152, 0.0722][n] *
        (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    );
  }, 0);
}
function theme(s) {
  const r = document.documentElement;
  r.dataset.theme = s.theme;
  r.classList.toggle("still", !s.motion);
  r.classList.toggle("compact", s.compact);
  for (const [k, val] of Object.entries({
    accent: s.accent,
    "on-accent": luminance(s.accent) > 0.18 ? "#000" : "#fff",
    "text-accent":
      s.theme === "Light"
        ? luminance(s.accent) < 0.17
          ? s.accent
          : "#5243b0"
        : luminance(s.accent) > 0.22
          ? s.accent
          : "#b7acff",
    custom: s.background,
    radius: s.radius + "px",
    size: s.size + "px",
    font:
      s.font === "Inter"
        ? '"Inter Variable"'
        : s.font === "Space Grotesk"
          ? '"Space Grotesk Variable"'
          : "system-ui",
  }))
    r.style.setProperty("--" + k, val);
}
a.theme = theme;
a.render = () => {
  const s = db.settings;
  // A settings refresh must not detach the active response or its stop button.
  if (v.busy && $("#messages .stream")) return;
  if ($("#prompt")) stopVoice();
  theme(s);
  document.body.classList.toggle("collapsed", !mobile() && s.collapsed);
  if (v.thread && !current()) {
    v.thread = "";
    v.project = "";
    v.page = "Overview";
  }
  sidebar();
  top();
  const screen = $("#screen");
  screen.className = "";
  if (["Overview", "Chat", "Voice Mode"].includes(v.page)) {
    screen.innerHTML = chatPage();
    bindChat();
  } else {
    screen.innerHTML =
      '<section class="workspace">' +
      (v.page === "Settings" ? settingsPage() : workspace()) +
      "</section>";
    if (v.page === "Settings") bindSettings();
    else bindWorkspace();
  }
  if (!$("#inspector").hidden) inspector();
  draw();
  tick();
};
a.sidebar = async () => {
  if (mobile()) {
    document.body.classList.toggle("drawer");
    $("main").inert = document.body.classList.contains("drawer");
  } else {
    const collapsed = !db.settings.collapsed;
    await api("config", { settings: { collapsed } });
    await sync(false);
    db.settings.collapsed = collapsed;
    document.body.classList.toggle("collapsed", !mobile() && collapsed);
    const preference = $('#screen [name="collapsed"]');
    if (preference) preference.checked = collapsed;
  }
};
$("#shade").onclick = () => a.sidebar();
const drafts = new Map();
const draftKey = (page, project, thread) =>
  thread || project || (page === "Chat" ? "Overview" : page);
const notices =
  typeof BroadcastChannel === "function"
    ? new BroadcastChannel("coco-session")
    : null;
if (notices) notices.onmessage = () => location.reload();
a.resetLocal = (kind) => {
  if (kind !== "memories") {
    drafts.clear();
    v.draft = "";
    v.files = [];
    v.proposals = [];
  }
  if (kind === "all")
    for (const key of Object.keys(localStorage))
      if (key.startsWith("seen-") || key === "coco-poll")
        localStorage.removeItem(key);
  notices?.postMessage("reload");
};
a.go = (page, project = "", thread = "", fresh = false) => {
  const key = draftKey(v.page, v.project, v.thread);
  if ($("#prompt") && !v.temp) {
    if (v.draft || v.files.length)
      drafts.set(key, {
        draft: v.draft,
        files: v.files,
        branchAt: v.branchAt,
        contact: v.contact,
        replies: v.replies,
        mode: v.mode,
        model: v.model,
        memory: v.memory,
      });
    else drafts.delete(key);
  }
  const record = db.threads.find((t) => t.id === thread);
  const destination = draftKey(page, project, thread);
  if (fresh) drafts.delete(destination);
  if (v.busy) {
    leaveChat();
    toast("Stopped the previous response.");
  }
  close();
  stopVoice();
  document.body.classList.remove("drawer");
  $("main").inert = false;
  if (innerWidth < 1150) $("#inspector").hidden = true;
  Object.assign(v, {
    page,
    project,
    thread,
    turns: [],
    temp:
      !thread &&
      !project &&
      ["Chat", "Voice Mode", "Overview"].includes(page) &&
      db.settings.temporary,
    mode: "",
    model: "",
    replies: record?.replies || false,
    memory: record?.memory !== false,
    draft: "",
    files: [],
    query: "",
    category: "",
    filter: "",
    from: "",
    branchAt: undefined,
    error: "",
    proposals:
      record?.turns
        .flatMap((t) => t.proposals || [])
        .filter((p) => Date.parse(p.expires) > Date.now()) || [],
    trace: undefined,
    contact: db.threads.find((t) => t.id === thread)?.contact || "",
    calendar: false,
    offset: 0,
  });
  if (
    !v.temp &&
    ["Chat", "Overview", "Voice Mode"].includes(page) &&
    drafts.has(destination)
  ) {
    const draft = drafts.get(destination);
    Object.assign(v, draft);
    if (record) {
      v.contact = record.contact;
      v.memory = record.memory && draft.memory;
    }
    drafts.delete(destination);
  }
  a.render();
  $("#screen").scrollTop = 0;
  const title = $("#screen h1");
  if (title) {
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }
};
a.new = (project = "") => {
  a.go("Chat", project, "", true);
  $("#prompt")?.focus();
};
a.thread = (id, turn) => {
  const t = db.threads.find((i) => i.id === id);
  if (t) {
    a.go("Chat", t.project, id);
    if (turn) {
      const body = $("#turn" + t.turns.findIndex((x) => x.id === turn));
      if (body) {
        body.scrollIntoView({ block: "center" });
        body.tabIndex = -1;
        body.focus();
      } else toast("Source turn unavailable");
    }
  } else toast("Source conversation unavailable");
};
a.palette = () => {
  const list = [
    ["New chat", "new", "plus"],
    ...Object.entries(symbols)
      .filter(([k]) => k !== "Chat")
      .map(([k, i]) => [k, "go:" + k, i]),
    ...[
      "threads",
      "projects",
      "tasks",
      "memories",
      "knowledge",
      "contacts",
    ].flatMap((k) =>
      db[k].map((i) => [
        i.title,
        k === "threads"
          ? "thread:" + i.id
          : k === "projects"
            ? "go:Projects:" + i.id
            : "edit:" + k + ":" + i.id,
        {
          threads: "message-square",
          projects: "folder",
          tasks: "square-check-big",
          memories: "brain",
          knowledge: "book-open",
          contacts: "users-round",
        }[k],
        [
          i.content,
          i.description,
          i.goals,
          i.notes,
          i.decisions,
          i.category,
          i.tags,
          i.folder,
          i.turns?.map((t) => t.text).join(" "),
        ].join(" "),
      ]),
    ),
  ];
  popup(
    "Search COCO",
    '<input autofocus id="command" aria-label="Search" placeholder="Search or jump to…"><div class="palette"></div>',
  );
  const input = $("#command"),
    box = $(".palette");
  let index = 0;
  input.oninput = () => {
    const matches = list.filter(([label, , , text]) =>
      (label + " " + (text || ""))
        .toLowerCase()
        .includes(input.value.toLowerCase()),
    );
    index = 0;
    box.innerHTML =
      matches
        .map(([label, act, i], n) => b(act, i, label, n === 0 ? "active" : ""))
        .join("") || empty("search", "No results");
    draw();
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") box.children[index]?.click();
    if (
      ["ArrowDown", "ArrowUp"].includes(e.key) &&
      box.querySelector("button")
    ) {
      e.preventDefault();
      box.children[index]?.classList.remove("active");
      index =
        (index + (e.key === "ArrowDown" ? 1 : -1) + box.childElementCount) %
        box.childElementCount;
      box.children[index].classList.add("active");
      box.children[index].scrollIntoView({ block: "nearest" });
    }
  };
  input.oninput();
};
document.addEventListener("keydown", (e) => {
  if (!db) return;
  if ((e.ctrlKey || e.metaKey) && ["k", "i"].includes(e.key.toLowerCase())) {
    if (modal().open) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    e.key.toLowerCase() === "k" ? a.palette() : a.new();
  }
  if (e.key === "Escape" && !modal().open) {
    if (v.busy) a.stop();
    else if (document.body.classList.contains("drawer")) a.sidebar();
    else $("#inspector").hidden = true;
  }
});
function viewport() {
  const vp = visualViewport;
  document.body.classList.toggle(
    "keyboard",
    (vp?.height || innerHeight) < 570 && innerWidth <= 900,
  );
  document.documentElement.style.setProperty(
    "--vh",
    (vp?.height || innerHeight) + "px",
  );
  document.documentElement.style.setProperty(
    "--offset",
    (vp?.offsetTop || 0) + "px",
  );
}
visualViewport?.addEventListener("resize", viewport);
visualViewport?.addEventListener("scroll", viewport);
viewport();
matchMedia("(max-width: 900px)").onchange = () => {
  document.body.classList.remove("drawer");
  $("main").inert = false;
  if (db) {
    top();
    document.body.classList.toggle(
      "collapsed",
      !mobile() && db.settings.collapsed,
    );
    draw();
  }
};
function tick() {
  if (!db) return;
  const now = DateTime.now().setZone(db.settings.zone);
  if ($("#clock"))
    $("#clock").textContent = now.toFormat("cccc, d LLLL yyyy   •   h:mm a");
  if ($("#greeting"))
    $("#greeting").textContent =
      db.settings.greeting ||
      "Good " +
        (now.hour < 12 ? "morning" : now.hour < 17 ? "afternoon" : "evening");
}
setInterval(tick, 15000);
async function schedule() {
  if (!db) return;
  try {
    const s = db.settings,
      d = await api("daily");
    db.daily = d;
    const now = DateTime.fromISO(d.now, { setZone: true });
    const items = [];
    const last = Number(
      localStorage.getItem("coco-poll") || now.toMillis() - 60000,
    );
    const floor = Math.max(now.toMillis() - 86400000, last);
    if (s.routines && s.proactive)
      for (const [time, label] of [
        [s.morning, "Morning briefing"],
        [s.evening, "Evening review"],
      ])
        if (
          now.toFormat("HH:mm") === time ||
          (+DateTime.fromISO(d.date + "T" + time, { zone: s.zone }) > floor &&
            now.toFormat("HH:mm") >= time)
        )
          items.push([
            d.date + label,
            label + " is ready. Open Daily Intelligence.",
          ]);
    if (s.notifications)
      for (const t of d.pending)
        if (
          t.kind === "Reminder" &&
          t.due <= now.toFormat("yyyy-MM-dd'T'HH:mm") &&
          (t.due.startsWith(d.date) ||
            +DateTime.fromISO(t.due, { zone: s.zone }) > floor)
        )
          items.push([t.id + t.due, t.title]);
    const fresh = items.filter(([id]) => !localStorage.getItem("seen-" + id));
    if (fresh.length) {
      const label =
        fresh
          .slice(0, 4)
          .map(([, text]) => text)
          .join(" · ") +
        (fresh.length > 4
          ? " · +" + (fresh.length - 4) + " more in Daily Intelligence"
          : "");
      toast(label);
      for (const [id] of fresh)
        localStorage.setItem("seen-" + id, String(now.toMillis()));
      if (s.notifications && window.Notification?.permission === "granted") {
        try {
          new Notification("COCO", { body: label });
        } catch {
          navigator.serviceWorker?.ready
            .then((sw) => sw.showNotification("COCO", { body: label }))
            .catch(() => {});
        }
      }
    }
    localStorage.setItem("coco-poll", String(now.toMillis()));
    for (const k of Object.keys(localStorage))
      if (
        k.startsWith("seen-") &&
        Number(localStorage.getItem(k)) < now.toMillis() - 7 * 86400000
      )
        localStorage.removeItem(k);
    v.pollFailed = false;
    if (
      v.page === "Daily Intelligence" &&
      !modal().open &&
      !$("#screen :focus")
    )
      a.render();
  } catch {
    if (!v.pollFailed)
      toast("Reminder check unavailable. Reconnect to resume.");
    v.pollFailed = true;
  }
}
a.locked = () => {
  if (db) {
    location.reload();
    return;
  }
  stopVoice();
  close();
  $("#sidebar").innerHTML = "";
  $("#bar").innerHTML = "";
  $("#inspector").hidden = true;
  $("#screen").innerHTML =
    '<section class="workspace unlock"><img width="54" src="/icon.svg" alt=""><h1>Unlock COCO</h1>' +
    form(
      field(
        "password",
        "Passphrase",
        "password",
        "",
        'autocomplete="current-password" required',
      ),
      "Unlock",
    ) +
    "</section>";
  submit(async (data) => {
    await api("unlock", data);
    location.reload();
  });
};
a.lock = async () => {
  await api("lock", {});
  notices?.postMessage("lock");
  location.reload();
};
async function start() {
  try {
    await sync(false);
    a.go(db.settings.start);
    schedule();
    setInterval(schedule, 30000);
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/service-worker.js").catch(() => {});
  } catch (e) {
    if ($(".unlock")) return;
    $("#screen").innerHTML =
      '<section class="workspace"><h1>COCO is offline</h1><p>Start the local server and reconnect to access your personal data.</p>' +
      b("retry", "rotate-ccw", "Reconnect", "primary") +
      "</section>";
    draw();
    console.error(e);
  }
}
a.retry = () => location.reload();
start();
