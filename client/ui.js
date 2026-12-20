import {
  createIcons,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  ArrowUp,
  ArrowRight,
  Mic,
  MicOff,
  AudioLines,
  Settings2,
  Settings,
  House,
  MessagesSquare,
  Brain,
  BrainCircuit,
  Folder,
  FolderOpen,
  SquareCheckBig,
  BookOpen,
  Sunrise,
  Sun,
  Moon,
  Lightbulb,
  Feather,
  UserRound,
  UsersRound,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  X,
  Check,
  Square,
  SlidersHorizontal,
  Paperclip,
  Clock3,
  CalendarDays,
  Calendar,
  Ellipsis,
  Pin,
  Archive,
  Trash2,
  Download,
  Upload,
  Pencil,
  Copy,
  RotateCcw,
  GitBranch,
  Info,
  Send,
  Sparkles,
  Star,
  Layers,
  Lock,
  ShieldCheck,
  History,
  MessageSquare,
  MessageSquarePlus,
  SquarePen,
  Command,
  Menu,
  FileText,
  Volume2,
  VolumeX,
  NotebookPen,
  Timer,
  LayoutGrid,
  Globe,
  Zap,
  ListChecks,
  Link,
  TriangleAlert,
  CloudOff,
  Cpu,
  PlusCircle,
  BrainCog,
  ChevronUp,
  BookMarked,
  Contact,
  MoveUpRight,
  Eye,
  Radio,
  MessageCircle,
  AlarmClock,
  SunMedium,
  NotebookTabs,
  CheckCheck,
  Bot,
} from "lucide";
const icons = {
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  ArrowUp,
  ArrowRight,
  Mic,
  MicOff,
  AudioLines,
  Settings2,
  Settings,
  House,
  MessagesSquare,
  Brain,
  BrainCircuit,
  Folder,
  FolderOpen,
  SquareCheckBig,
  BookOpen,
  Sunrise,
  Sun,
  Moon,
  Lightbulb,
  Feather,
  UserRound,
  UsersRound,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  X,
  Check,
  Square,
  SlidersHorizontal,
  Paperclip,
  Clock3,
  CalendarDays,
  Calendar,
  Ellipsis,
  Pin,
  Archive,
  Trash2,
  Download,
  Upload,
  Pencil,
  Copy,
  RotateCcw,
  GitBranch,
  Info,
  Send,
  Sparkles,
  Star,
  Layers,
  Lock,
  ShieldCheck,
  History,
  MessageSquare,
  MessageSquarePlus,
  SquarePen,
  Command,
  Menu,
  FileText,
  Volume2,
  VolumeX,
  NotebookPen,
  Timer,
  LayoutGrid,
  Globe,
  Zap,
  ListChecks,
  Link,
  TriangleAlert,
  CloudOff,
  Cpu,
  PlusCircle,
  BrainCog,
  ChevronUp,
  BookMarked,
  Contact,
  MoveUpRight,
  Eye,
  Radio,
  MessageCircle,
  AlarmClock,
  SunMedium,
  NotebookTabs,
  CheckCheck,
  Bot,
};
export const draw = () =>
  createIcons({
    icons,
    attrs: { "stroke-width": 1.75, "aria-hidden": "true" },
  });
export const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
export const h = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const icon = (name) =>
  name ? '<i data-lucide="' + name + '"></i>' : "";
export const button = (act, symbol, label = "", cls = "", title = label) =>
  '<button type="button" data-act="' +
  h(act) +
  '" class="' +
  cls +
  '" title="' +
  h(title) +
  '" aria-label="' +
  h(title) +
  '">' +
  icon(symbol) +
  h(label) +
  "</button>";
export const ib = (act, symbol, title) =>
  button(act, symbol, "", "icon", title);
export const title = (s) =>
  s
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
export const state = {
  page: "Overview",
  project: "",
  thread: "",
  draft: "",
  temp: false,
  turns: [],
  files: [],
  memory: true,
  mode: "",
  model: "",
  query: "",
  category: "",
  filter: "",
  sort: "",
  tab: "General",
  proposals: [],
};
export let db;
export const actions = {};
let timer;
export function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 4200);
}
export async function api(
  path,
  data,
  method = data === undefined ? "GET" : "POST",
) {
  const response = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Coco": "local" },
    body: JSON.stringify(data),
  });
  if (response.status === 204) return;
  if (response.status === 423) {
    actions.locked();
    throw Error("COCO is locked");
  }
  const result = await response
    .json()
    .catch(() => ({ error: "Request failed. Try again shortly." }));
  if (!response.ok) throw Error(result.error || "Request failed");
  return result;
}
export async function sync(render = true) {
  db = await api("state");
  if (render) actions.render();
}
export async function config(settings, profile, key) {
  await api("config", { settings, profile, key, revision: db.configRevision });
  await sync();
}
export const modal = () => $("#modal");
export const close = () => {
  modal().close();
  modal().replaceChildren();
};
modal().addEventListener("close", () => {
  if (!modal().open) modal().replaceChildren();
});
export function popup(name, html, wide = false) {
  const el = modal();
  el.className = wide ? "wide" : "";
  el.innerHTML =
    '<div class="spread modalhead"><h2 id="dialog-title">' +
    h(name) +
    "</h2>" +
    ib("close", "x", "Close") +
    "</div>" +
    html;
  el.setAttribute("aria-labelledby", "dialog-title");
  if (!el.open) el.showModal();
  el.scrollTop = 0;
  draw();
  el.querySelector("[autofocus]")?.focus();
}
export function confirmAction(name, message, fn, label = "Delete") {
  popup(
    name,
    "<p>" +
      h(message) +
      "</p><footer>" +
      button("close", "", "Cancel") +
      button("confirm", "", label, "danger") +
      "</footer>",
  );
  actions.confirm = async () => {
    await fn();
    close();
  };
}
export function download(name, data) {
  const url = URL.createObjectURL(
    new Blob([typeof data === "string" ? data : JSON.stringify(data)], {
      type: "application/octet-stream",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const options = (list, value) =>
  list
    .map((i) => {
      const [v, k] = Array.isArray(i) ? i : [i, i];
      return (
        '<option value="' +
        h(v) +
        '" ' +
        (v === value ? "selected" : "") +
        ">" +
        h(k) +
        "</option>"
      );
    })
    .join("");
export function field(
  key,
  label = title(key),
  type = "text",
  value = "",
  extra = "",
) {
  const n = ' name="' + key + '" ' + extra,
    v = ' value="' + h(value) + '"';
  if (type === "check")
    return (
      '<label class="switch"><input type="checkbox" ' +
      n +
      (value ? " checked" : "") +
      "><span>" +
      h(label) +
      "</span></label>"
    );
  return (
    '<label class="field"><span>' +
    h(label) +
    "</span>" +
    (Array.isArray(type)
      ? "<select" + n + ">" + options(type, value) + "</select>"
      : type === "area"
        ? '<textarea rows="4" ' + n + ">" + h(value) + "</textarea>"
        : '<input type="' + type + '" ' + n + v + ">") +
    (type === "range" ? "<output>" + h(value) + "</output>" : "") +
    "</label>"
  );
}
export function values(form) {
  const result = {};
  for (const e of form.elements)
    if (e.name && !e.disabled)
      result[e.name] =
        e.type === "checkbox"
          ? e.checked
          : ["range", "number"].includes(e.type)
            ? Number(e.value)
            : e.value.trim();
  return result;
}
export function form(body, label = "Save", before = "") {
  return (
    '<form id="editor">' +
    body +
    '<div class="error" role="alert"></div><footer>' +
    before +
    '<button class="primary">' +
    h(label) +
    "</button></footer></form>"
  );
}
export function submit(fn, selector = "#editor") {
  const target =
    (modal().open && modal().querySelector(selector)) || $(selector);
  target.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget,
      btn = f.querySelector("button:not([type=button])");
    if (btn) btn.disabled = true;
    try {
      await fn(values(f), f);
    } catch (err) {
      const box = f.querySelector(".error");
      if (box) box.textContent = err.message;
      else toast(err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  };
}
export const empty = (symbol, text) =>
  '<div class="empty">' + icon(symbol) + h(text) + "</div>";
export const heading = (name, subtitle, tools = "") =>
  '<div class="spread heading"><div><h1>' +
  h(name) +
  "</h1><p>" +
  h(subtitle) +
  '</p></div><div class="row wrap">' +
  tools +
  "</div></div>";
export function pick(accept, fn, multiple = false) {
  const el = document.createElement("input");
  el.type = "file";
  el.accept = accept;
  el.multiple = multiple;
  el.onchange = async () => {
    try {
      if (el.files.length) await fn(multiple ? [...el.files] : el.files[0]);
    } catch (e) {
      toast(e.message);
    }
  };
  el.click();
}
actions.close = close;
document.addEventListener("input", (e) => {
  if (e.target.type === "range")
    e.target.nextElementSibling.value = e.target.value;
});
document.addEventListener("click", async (e) => {
  const el = e.target.closest("button[data-act]");
  if (!el) return;
  const [key, ...args] = el.dataset.act.split(":");
  try {
    await actions[key](...args);
  } catch (err) {
    if (modal().open && modal().querySelector(".error"))
      modal().querySelector(".error").textContent = err.message;
    else toast(err.message);
  }
});
