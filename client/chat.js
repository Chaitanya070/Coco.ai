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
  toast,
  empty,
  options,
  field,
  form,
  submit,
  pick,
  download,
  confirmAction,
} from "./ui.js";
import { animate } from "./orb.js";
import { markdown } from "./markdown.js";
import {
  voiceActions,
  stopVoice,
  speak,
  bindVoice,
  recording,
} from "./voice.js";
export { stopVoice };
const current = () => db.threads.find((t) => t.id === v.thread);
const turns = () => (v.temp ? v.turns : current()?.turns || []);
const model = () => v.model || db.settings.model;
const persona = () => v.mode || db.settings.mode;
const modes = () => [
  ...Object.keys(db.modes),
  ...db.personas.map((p) => [p.id, p.title]),
];
const label = () =>
  model()
    .replace("gemini-", "Gemini ")
    .replaceAll("-", " ")
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
const project = () => db.projects.find((p) => p.id === v.project);
const supported = () => db.registry.find((m) => m.name === model())?.media;
let controller;
function orb() {
  return (
    '<div class="orb ' +
    db.settings.orb +
    '"><canvas width="880" height="680" data-state="idle" role="img" aria-label="COCO idle"></canvas></div>'
  );
}
function status(value) {
  const c = $(".orb canvas");
  if (c) {
    c.dataset.state = value;
    c.setAttribute("aria-label", "COCO " + value);
  }
}
function highlights() {
  const upcoming = db.daily.groups.Reminders?.[0],
    active = db.daily.groups.Projects?.[0];
  return !db.settings.proactive
    ? ""
    : '<div class="highlights">' +
        (upcoming
          ? b(
              "edit:tasks:" + upcoming.id,
              "alarm-clock",
              upcoming.title + " · " + upcoming.due.replace("T", " "),
            )
          : "") +
        (active ? b("go:Projects:" + active.id, "folder", active.title) : "") +
        "</div>";
}
function composer() {
  const s = db.settings;
  return (
    '<div class="composer-wrap">' +
    (v.temp
      ? '<div class="notice">Temporary · No local history or personal context. Gemini policies still apply. ' +
        b("temporary", "", "Exit") +
        "</div>"
      : "") +
    '<div class="composer"><div id="files"></div><textarea id="prompt" aria-label="Message COCO" rows="1" placeholder="Ask ' +
    h(s.assistant) +
    ' anything…">' +
    h(v.draft) +
    '</textarea><div class="spread controls"><div class="row">' +
    (supported() ? ib("attach", "plus", "Attach files") : "") +
    '<button class="model" data-act="model" title="Choose Gemini model"><span class="gem"></span>' +
    h(label()) +
    icon("chevron-down") +
    "</button>" +
    ib("options", "sliders-horizontal", "Personality and privacy") +
    '</div><div class="row">' +
    (s.voice ? ib("mic", "mic", "Voice input") : "") +
    '<button title="Send message" aria-label="Send message" class="send" data-act="send">' +
    icon("arrow-up") +
    "</button></div></div></div></div>"
  );
}
export function chatPage() {
  const voice = v.page === "Voice Mode",
    home = v.page === "Overview";
  if (home || (voice && !turns().length && !v.busy && !v.error))
    return (
      '<div class="home">' +
      orb() +
      (voice
        ? "<h1>Voice mode</h1>" + voiceActions(true)
        : '<h1><span id="greeting"></span>' +
          (db.profile.name ? ", <em>" + h(db.profile.name) + "</em>" : "") +
          '</h1><p id="clock"></p>') +
      '<div class="voice-status" role="status"></div>' +
      composer() +
      (voice
        ? ""
        : '<div class="chips">' +
          b("go:Daily Intelligence", "sunrise", "Daily briefing") +
          (db.settings.proactive && db.settings.brief.includes("Priorities")
            ? b("plan", "list-checks", "View priorities")
            : "") +
          b("idea", "lightbulb", "Brainstorm") +
          b("go:Communication", "feather", "Write a reply") +
          "</div>" +
          highlights()) +
      "</div>"
    );
  return (
    '<div class="chat">' +
    (project()
      ? '<div class="row project-tag">' +
        b("go:Projects:" + v.project, "folder", project().title) +
        "</div>"
      : "") +
    '<div id="messages">' +
    (!turns().length && !v.busy && !v.error
      ? '<div class="center">' + orb() + "<h1>What’s on your mind?</h1></div>"
      : "") +
    "</div>" +
    (voice && !v.busy ? voiceActions(false) : "") +
    '<div class="voice-status" role="status"></div>' +
    composer() +
    "</div>"
  );
}
function refinements() {
  return v.contact || current()?.replies || v.replies
    ? '<div class="row wrap">' +
        [
          "Shorter",
          "More natural",
          "Less formal",
          "More respectful",
          "Change language",
        ]
          .map((k) => b("refine:" + k, "", k, "soft"))
          .join("") +
        "</div>"
    : "";
}
a.refine = (key) => {
  const input = $("#prompt");
  input.value =
    key === "Change language"
      ? "Rewrite the options in "
      : "Make the three options " + key.toLowerCase() + ".";
  input.oninput();
  input.focus();
};
function message(t, i) {
  const user = t.role === "user";
  return (
    '<article class="' +
    (user ? "user" : "answer") +
    '"><div class="who">' +
    (user ? "" : '<img src="/icon.svg" alt="">') +
    h(user ? "You" : db.settings.assistant) +
    "<small>" +
    new Date(t.at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: db.settings.zone,
    }) +
    '</small></div><div class="body" id="turn' +
    i +
    '">' +
    (user ? h(t.text) : "") +
    "</div>" +
    (t.trace?.omitted?.length
      ? "<small>Context limited · " + h(t.trace.omitted.join(", ")) + "</small>"
      : "") +
    (t.files?.length
      ? "<small>" + t.files.map(h).join(" · ") + "</small>"
      : "") +
    '<div class="row tools">' +
    ib("copy:" + i, "copy", "Copy") +
    (user
      ? ib("editTurn:" + i, "pencil", "Edit and resend")
      : ib("regen:" + i, "rotate-ccw", "Regenerate") +
        ib("trace:" + i, "layers", "Inspect context") +
        (db.settings.voice ? ib("speak:" + i, "volume-2", "Read aloud") : "") +
        ib("silence", "volume-x", "Stop speech")) +
    ib("branch:" + i, "git-branch", "Branch from here") +
    "</div></article>"
  );
}
export function bindChat() {
  bindVoice(status, attach, supported());
  const input = $("#prompt"),
    box = $("#messages");
  if (box) {
    const history = turns().slice(0, v.branchAt);
    box.insertAdjacentHTML(
      "beforeend",
      history.map(message).join("") +
        (history.length && !v.busy ? refinements() : "") +
        v.proposals
          .map(
            (p, i) =>
              b(
                "proposal:" + i,
                "square-check-big",
                "Review " + p.kind + " · " + p.title,
                "soft",
              ) + ib("dismiss:" + p.id, "x", "Dismiss suggestion"),
          )
          .join("") +
        (v.error
          ? '<div class="notice error">' +
            orb() +
            h(v.error) +
            b("model", "sparkles", "Change model") +
            b("connection", "settings", "AI settings") +
            b("send", "rotate-ccw", "Retry") +
            "</div>"
          : "") +
        (v.branchAt !== undefined
          ? '<div class="notice">New branch · The original stays unchanged. ' +
            b("unbranch", "", "Cancel") +
            "</div>"
          : ""),
    );
    history.forEach((t, i) => {
      if (t.role === "model") markdown($("#turn" + i), t.text);
    });
    box.scrollTop = box.scrollHeight;
  }
  if ($(".orb canvas")) {
    animate($(".orb canvas"), db.settings.motion);
    if (!navigator.onLine) status("disconnected");
    else if (v.error) status("error");
  }
  input.oninput = () => {
    v.draft = input.value;
    input.style.height = "auto";
    input.style.height =
      Math.min(input.scrollHeight, Math.max(65, innerHeight * 0.22)) + "px";
  };
  input.onkeydown = (e) => {
    if (
      e.key === "Enter" &&
      !e.isComposing &&
      !e.shiftKey &&
      (db.settings.enter || e.ctrlKey || e.metaKey)
    ) {
      e.preventDefault();
      if (!v.busy) a.send();
    }
  };
  input.oninput();
  files();
  $(".composer").ondragover = (e) => e.preventDefault();
  $(".composer").ondrop = (e) => {
    e.preventDefault();
    attach([...e.dataTransfer.files]).catch((e) => toast(e.message));
  };
}
function files() {
  $("#files").innerHTML =
    v.files
      .map(
        (f, i) =>
          "<span>" +
          (f.mime.startsWith("image/")
            ? '<img alt="" src="data:' + f.mime + ";base64," + f.data + '">'
            : f.mime.startsWith("audio/")
              ? '<audio controls preload="metadata" src="data:' +
                f.mime +
                ";base64," +
                f.data +
                '"></audio>'
              : "") +
          h(f.name) +
          ib("detach:" + i, "x", "Remove attachment") +
          "</span>",
      )
      .join("") +
    (v.files.length
      ? "<small>Sent to Gemini with your message. Only names are kept locally.</small>"
      : "");
  draw();
}
async function attach(items) {
  status("processing");
  try {
    await readAttachments(items);
  } finally {
    status("idle");
  }
}
async function readAttachments(items) {
  const prompt = $("#prompt");
  if (!supported()) throw Error("Choose a multimodal model.");
  let list = [...v.files];
  for (const item of items) {
    const mime = /\.(txt|md|json|js|css|py|ts|csv)$/i.test(item.name)
      ? "text/plain"
      : item.type;
    if (
      ![
        "image/png",
        "image/jpeg",
        "image/webp",
        "application/pdf",
        "audio/wav",
        "audio/mpeg",
        "text/plain",
      ].includes(mime)
    )
      throw Error("Unsupported attachment.");
    if (item.size > 5000000 || list.length >= 4)
      throw Error("Limit of 4 files and 5 MB per file.");
    const data = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result.split(",")[1]);
      r.onerror = reject;
      r.readAsDataURL(item);
    });
    list.push({ name: item.name, mime, data });
  }
  if (list.reduce((n, f) => n + f.data.length, 0) > 10000000)
    throw Error("Limit of 7.5 MB in total.");
  if (!prompt?.isConnected || v.busy) return;
  v.files = list;
  files();
}
a.attach = () =>
  pick(
    ".txt,.md,.json,.js,.css,.py,.ts,.csv,.png,.jpg,.jpeg,.webp,.pdf,.mp3,.wav",
    attach,
    true,
  );
a.detach = (i) => {
  v.files.splice(i, 1);
  files();
};
a.idea = () => {
  const p = $("#prompt");
  p.value = "Help me brainstorm ideas for ";
  p.oninput();
  p.focus();
};
a.plan = () => {
  a.go("Daily Intelligence");
  $("#Priorities")?.scrollIntoView({
    behavior: db.settings.motion ? "smooth" : "auto",
  });
};
a.model = () =>
  popup(
    "Choose a model",
    db.registry
      .filter((m) => m.available !== false)
      .map((m) =>
        b(
          "choose:" + m.name,
          m.name === model() ? "check" : "sparkles",
          m.name +
            (m.verified
              ? " · Verified"
              : m.available
                ? " · Listed"
                : " · Untested"),
          "menuitem",
        ),
      )
      .join("") +
      "<p>Availability depends on your Gemini account. Models never switch automatically.</p>" +
      b("connection", "settings", "AI settings"),
  );
a.choose = (name) => {
  if (v.files.length && !db.registry.find((m) => m.name === name).media)
    return toast("Remove attachments first");
  v.model = name;
  close();
  a.render();
};
a.options = () => {
  popup(
    "Chat preferences",
    form(
      field("mode", "Personality", modes(), persona()) +
        field(
          "memory",
          "Use approved memories",
          "check",
          db.settings.memory && v.memory,
          db.settings.memory ? "" : "disabled",
        ) +
        (v.thread || v.project
          ? ""
          : field("temporary", "Temporary conversation", "check", v.temp)) +
        "<p>Temporary chats omit profile, memory and project data. Gemini still receives your messages.</p>",
      "Apply",
    ),
  );
  submit(async (data) => {
    if (v.thread && db.settings.memory && v.memory !== !!data.memory) {
      await api("records/threads", {
        id: v.thread,
        memory: !!data.memory,
        expected: current().updated,
      });
      await sync(false);
    }
    v.mode = data.mode;
    v.memory = !!data.memory;
    if (data.temporary !== undefined && data.temporary !== v.temp) {
      v.temp = data.temporary;
      v.turns = [];
    }
    close();
    a.render();
  });
};
a.temporary = () => {
  v.turns = [];
  v.temp = false;
  v.draft = "";
  v.files = [];
  v.error = "";
  v.trace = undefined;
  v.branchAt = undefined;
  a.render();
};
a.stop = () => controller?.abort();
export function leaveChat() {
  controller?.abort();
  controller = undefined;
  v.busy = false;
}
a.send = async () => {
  if (v.busy) return;
  if (recording())
    return toast("Stop recording before sending your voice note.");
  const text =
    v.draft.trim() ||
    (v.files.some((f) => f.mime.startsWith("audio/"))
      ? "Respond to my spoken message."
      : v.files.length
        ? "Analyze these attachments."
        : "");
  if (!text) {
    $("#prompt").focus();
    return;
  }
  if (db.key === "Not connected") {
    popup(
      "Connect Gemini",
      "<p>AI replies require a Gemini API key. Local workspaces and briefings are ready to use. Save your key to send this draft.</p>" +
        form(
          field(
            "key",
            "Gemini API key",
            "password",
            "",
            'required minlength="16" autocomplete="off"',
          ),
          "Save key",
        ),
    );
    submit(async (data) => {
      await api("key", data);
      close();
      await sync();
      toast("Key saved. Send your message when ready.");
    });
    return;
  }
  stopVoice();
  const body = {
    text,
    replies: !!(v.replies || current()?.replies),
    files: v.files,
    thread: v.thread,
    project: v.project,
    contact: v.contact || "",
    model: model(),
    mode: persona(),
    memory: v.memory,
    temporary: v.temp,
    history: v.temp
      ? v.turns
          .slice(0, v.branchAt)
          .slice(-14)
          .map(({ role, text }) => ({ role, text }))
      : [],
    branchAt: v.branchAt,
  };
  v.error = "";
  v.busy = true;
  v.proposals = [];
  if (v.page !== "Voice Mode") v.page = "Chat";
  const request = new AbortController();
  controller = request;
  let box,
    answer = "";
  try {
    a.render();
    box = $("#messages");
    box.insertAdjacentHTML(
      "beforeend",
      '<article class="user"><div class="body">' +
        h(text) +
        '</div></article><article class="answer"><div class="who"><img src="/icon.svg" alt="">' +
        h(db.settings.assistant) +
        '</div><div class="stream loading" role="status">Thinking…</div></article>',
    );
    box.scrollTop = box.scrollHeight;
    const output = $(".stream");
    output.parentElement.querySelector(".who img").outerHTML = orb();
    animate($(".orb canvas"), db.settings.motion);
    status("thinking");
    $("#prompt").value = "";
    $("#prompt").disabled = true;
    $$(".composer button,.tools button,.notice button").forEach(
      (el) => (el.disabled = true),
    );
    $(".send").outerHTML = b("stop", "square", "", "send", "Stop generation");
    draw();
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Coco": "local" },
      body: JSON.stringify(body),
      signal: request.signal,
    });
    if (res.status === 423) return a.locked();
    if (!res.ok)
      throw Error(
        (await res.json().catch(() => null))?.error ||
          "Request failed. Please retry.",
      );
    let buffer = "",
      done;
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      request.signal.throwIfAborted();
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.error) throw Error(event.error);
        if (event.delta) {
          status("responding");
          const follow =
            box.scrollHeight - box.scrollTop - box.clientHeight < 95;
          answer += event.delta;
          output.classList.remove("loading");
          output.textContent = answer;
          if (follow) box.scrollTop = box.scrollHeight;
        }
        // Only show proposals that were committed with a successful reply.
        if (event.done) done = event.done;
      }
    }
    if (!done) throw Error("Connection interrupted.");
    if (v.temp) v.turns = [...v.turns.slice(0, v.branchAt), ...done.turns];
    else {
      await sync(false);
      if (controller !== request) return;
      v.thread = done.id;
      v.proposals = current()
        .turns.flatMap((t) => t.proposals || [])
        .filter((p) => Date.parse(p.expires) > Date.now());
    }
    v.files = [];
    v.draft = "";
    v.branchAt = undefined;
    v.trace = undefined;
  } catch (e) {
    if (controller !== request) return;
    v.proposals =
      current()
        ?.turns.flatMap((t) => t.proposals || [])
        .filter((p) => Date.parse(p.expires) > Date.now()) || [];
    v.error =
      e.name === "AbortError"
        ? "Stopped. Your draft is ready to edit."
        : e.message;
  } finally {
    if (controller === request) {
      controller = undefined;
      const scroll =
        box && box.scrollHeight - box.scrollTop - box.clientHeight > 100
          ? box.scrollTop
          : null;
      v.busy = false;
      a.render();
      if (scroll !== null && $("#messages")) $("#messages").scrollTop = scroll;
      if (
        !v.error &&
        answer &&
        db.settings.voice &&
        (db.settings.playback || v.page === "Voice Mode") &&
        !db.settings.mute
      )
        speak(answer);
    }
  }
};
a.dismiss = async (id) => {
  await api("proposals/dismiss", { id });
  v.proposals = v.proposals.filter((p) => p.id !== id);
  await sync();
};
a.proposal = (i) => a.edit("tasks", "", v.proposals[i]);
a.copy = async (i) => {
  await navigator.clipboard.writeText(turns()[i].text);
  toast("Copied");
};
a.editTurn = (i) => {
  v.branchAt = +i;
  v.draft = turns()[i].text;
  a.render();
  $("#prompt").focus();
};
a.regen = (i) => {
  a.editTurn(+i - 1);
  if (turns()[+i - 1].files?.length)
    return toast(
      "Reattach the original files, or press Send to continue with text only.",
    );
  a.send();
};
a.branch = (i) => {
  v.branchAt = +i + 1;
  v.draft = "";
  a.render();
  $("#prompt").focus();
};
a.unbranch = () => {
  v.branchAt = undefined;
  v.draft = "";
  a.render();
};
a.threadOptions = (id) => {
  const t = db.threads.find((i) => i.id === id);
  popup(
    "Conversation",
    form(
      field("title", "Title", "text", t.title, 'required maxlength="160"') +
        field("pinned", "Pinned", "check", t.pinned) +
        field("archived", "Archived", "check", t.archived) +
        '<div class="row wrap">' +
        ["md", "json", "txt"]
          .map((k) =>
            b("exportThread:" + id + ":" + k, "download", k.toUpperCase()),
          )
          .join("") +
        "</div>",
      "Save",
      b("delete:threads:" + id, "trash-2", "Delete", "danger"),
    ),
  );
  submit(async (obj) => {
    await api("records/threads", { id, ...obj, expected: t.updated });
    close();
    await sync();
  });
};
a.exportThread = (id, k) => {
  const t = db.threads.find((i) => i.id === id);
  download(
    "conversation." + k,
    k === "json"
      ? t
      : t.turns
          .map(
            (x) =>
              (k === "md" ? "## " : "") +
              x.role +
              " · " +
              x.at +
              "\n\n" +
              x.text,
          )
          .join("\n\n"),
  );
};
a.inspect = () => {
  const p = $("#inspector");
  p.hidden = !p.hidden;
  v.trace = undefined;
  if (!p.hidden) inspector();
};
a.trace = (i) => {
  v.trace = +i;
  $("#inspector").hidden = false;
  inspector();
};
export function inspector() {
  const s = db.settings,
    t = turns()[v.trace ?? turns().length - 1]?.trace;
  const items = t?.memories
    .map((m) => {
      const item = db.memories.find((i) => i.id === m.id);
      if (item && t.revisions?.[m.id] !== item.updated)
        return "<section>Memory changed since this reply</section>";
      return db.review[m.id]?.usable
        ? "<section>" +
            b("edit:memories:" + m.id, "brain", item.title) +
            "<p>Score " +
            m.score +
            " · " +
            h(m.reasons.join(" · ")) +
            "</p></section>"
        : "";
    })
    .join("");
  $("#inspector").innerHTML =
    '<div class="spread"><h2>Context</h2>' +
    ib("inspect", "x", "Close panel") +
    "</div><small>Session</small><p>" +
    h(v.temp ? "Temporary" : current()?.title || "New conversation") +
    "</p><small>Model</small><p>" +
    h(t?.model || model()) +
    "</p><small>Personality</small><p>" +
    h(
      t
        ? t.mode || "Not recorded"
        : db.personas.find((p) => p.id === persona())?.title || persona(),
    ) +
    "</p><small>Project</small><p>" +
    h(
      t?.project && t.revisions?.[t.project] !== project()?.updated
        ? "Project changed"
        : project()?.title || "Personal",
    ) +
    "</p><small>Retrieved memories</small>" +
    (items || "<p>None available for this response.</p>") +
    (t
      ? "<small>Input context</small><p>" +
        t.turns +
        " prior turns · ~" +
        Math.ceil(t.chars / 3) +
        " tokens before files and tools</p><p>Profile · " +
        h(t.profile.join(", ") || "None") +
        "</p><p>Tools used · " +
        h(t.tools.join(", ") || "None") +
        "</p><p>Available tools · " +
        h(t.available?.join(", ") || "None") +
        "</p><p>Tasks · " +
        h(
          t.tasks
            ?.map(
              (id) =>
                db.tasks.find(
                  (x) => x.id === id && x.updated === t.revisions?.[id],
                )?.title || "Changed or removed",
            )
            .join(", ") || "None",
        ) +
        "</p><p>Omitted · " +
        h(t.omitted?.join(", ") || "None") +
        "</p>" +
        t.documents
          .map((id) => {
            const d = db.knowledge.find((x) => x.id === id);
            return d && d.updated === t.revisions?.[id]
              ? b("edit:knowledge:" + id, "book-open", d.title)
              : "Document changed or removed";
          })
          .join("")
      : "<p>Select the layers icon on a response to see its sources.</p>") +
    b("go:Memory Vault", "brain", "Memory Vault", "soft");
  draw();
}
a.speak = (i) => speak(turns()[i].text);
