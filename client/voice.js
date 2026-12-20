import {
  db,
  actions as a,
  state as v,
  $,
  $$,
  button as b,
  confirmAction,
  toast,
} from "./ui.js";

const speechAPI = () =>
  window.SpeechRecognition || window.webkitSpeechRecognition;
const canRecord = () =>
  !!(
    navigator.mediaDevices?.getUserMedia &&
    window.MediaRecorder &&
    window.AudioContext
  );
let rec, clip, utterance, setOrb, attach, supportsAudio;
export const recording = () => !!clip;
export function bindVoice(status, ingest, media) {
  setOrb = status;
  attach = ingest;
  supportsAudio = media;
  controls();
}
export function voiceActions(intro) {
  const speech = !!speechAPI();
  if (!db.settings.voice)
    return (
      "<p>Voice is off. You can still type a message.</p>" +
      b("voiceSettings", "settings", "Voice settings", "soft")
    );
  const record = canRecord();
  const help = speech
    ? "Talk to dictate, then review and send. Your browser may process speech online."
    : record
      ? "Dictation is unavailable here. Record a voice note or type a message."
      : "Microphone input is unavailable in this browser. Type or attach an audio file.";
  return (
    (intro ? '<p class="voice-help">' + help + "</p>" : "") +
    '<div class="voice-actions row wrap">' +
    (speech ? b("mic", "mic", "Talk", "primary") : "") +
    (record
      ? b("record", "audio-lines", "Record note", speech ? "soft" : "primary")
      : "") +
    (window.speechSynthesis ? b("silence", "volume-x", "Stop audio") : "") +
    b("voiceSettings", "settings", "", "icon", "Voice settings") +
    "</div>"
  );
}
a.voiceSettings = () => {
  v.tab = "Voice";
  a.go("Settings");
};
function feedback(text, state = "idle") {
  const indicator = $(".voice-status");
  if (indicator) indicator.textContent = text;
  setOrb?.(state);
}
function controls() {
  const active = !!clip || !!rec;
  for (const btn of $$('[data-act="mic"],[data-act="record"]')) {
    const note = btn.dataset.act === "record";
    const isActive = note ? !!clip : !!rec;
    btn.disabled = active && !isActive;
    const label = isActive ? "Stop" : note ? "Record note" : "Talk";
    btn.setAttribute("aria-pressed", String(isActive));
    btn.title = isActive
      ? "Stop microphone"
      : note
        ? "Record voice note"
        : "Voice input";
    btn.setAttribute("aria-label", btn.title);
    if (!btn.classList.contains("icon")) {
      for (const n of [...btn.childNodes]) if (n.nodeType === 3) n.remove();
      btn.append(label);
    }
  }
  for (const btn of $$('.voice-actions [data-act="silence"]'))
    btn.disabled = !utterance;
}
function meter(session) {
  const ctx = (session.meter = new AudioContext());
  const analyser = ctx.createAnalyser();
  ctx.createMediaStreamSource(session.stream).connect(analyser);
  analyser.fftSize = 256;
  const levels = new Uint8Array(analyser.frequencyBinCount);
  const start = performance.now();
  const draw = () => {
    if (session !== clip || !session.meter) return;
    analyser.getByteFrequencyData(levels);
    const bars = Array.from(
      levels.slice(0, 12),
      (n) => "▁▂▃▄▅▆▇█"[n >> 5],
    ).join("");
    feedback(
      "Recording · " +
        Math.floor((performance.now() - start) / 1000) +
        "s · " +
        bars +
        " · Tap Stop",
      "listening",
    );
    session.frame = requestAnimationFrame(draw);
  };
  draw();
}
function stopTracks(session) {
  clearTimeout(session.timer);
  cancelAnimationFrame(session.frame);
  session.meter?.close().catch(() => {});
  session.meter = null;
  session.stream?.getTracks().forEach((t) => t.stop());
}
export function stopVoice() {
  const old = rec;
  rec = null;
  if (old) {
    old.onresult = old.onerror = old.onend = null;
    try {
      old.abort();
    } catch {}
  }
  if (clip) {
    const session = clip;
    clip = null;
    if (session.recorder?.state === "recording") session.recorder.stop();
    stopTracks(session);
  }
  utterance = null;
  window.speechSynthesis?.cancel();
  feedback("");
  controls();
}
a.silence = () => {
  utterance = null;
  window.speechSynthesis?.cancel();
  if (!clip && !rec) feedback("");
  controls();
};
export function speak(text) {
  const s = db.settings;
  if (!s.voice || s.mute)
    return toast("Speech is disabled or muted in Voice settings.");
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance)
    return feedback(
      "Playback is unavailable in this browser. Your reply is above.",
    );
  stopVoice();
  try {
    const u = new SpeechSynthesisUtterance(text);
    utterance = u;
    u.voice =
      speechSynthesis.getVoices().find((x) => x.name === s.speech) || null;
    u.rate = s.speed;
    u.pitch = s.pitch;
    u.lang = u.voice?.lang || s.locale;
    u.onstart = () => {
      if (utterance === u) feedback("Speaking…", "responding");
    };
    u.onend = u.onerror = (e) => {
      if (utterance !== u) return;
      utterance = null;
      feedback(
        e.type === "error"
          ? "Playback unavailable. Check Voice settings or use Read aloud."
          : "",
      );
      controls();
    };
    controls();
    speechSynthesis.speak(u);
  } catch {
    utterance = null;
    controls();
    feedback("Unable to play speech in this browser.");
  }
}
function stopInput() {
  if (clip) {
    if (clip.recorder?.state === "recording") {
      clip.recorder.stop();
      stopTracks(clip);
      feedback("Preparing voice note…", "processing");
    } else if (!clip.recorder) stopVoice();
    return true;
  }
  if (rec) {
    try {
      rec.stop();
    } catch {
      stopVoice();
    }
    return true;
  }
  return false;
}
function requestMic(kind, notice, fn) {
  const key = "coco-mic-" + kind;
  if (sessionStorage.getItem(key)) return fn();
  confirmAction(
    "Use your microphone?",
    notice,
    () => {
      sessionStorage.setItem(key, "1");
      void fn();
    },
    "Continue",
  );
}
a.mic = () => {
  if (v.busy || stopInput()) return;
  if (!db.settings.voice) return toast("Enable voice in Settings first.");
  const Speech = speechAPI();
  if (!Speech) return a.record();
  requestMic(
    "dictate",
    "Your browser may send speech to its transcription provider. Review the text before sending it to Gemini.",
    () => {
      stopVoice();
      const input = $("#prompt"),
        base = input.value;
      try {
        const r = new Speech();
        rec = r;
        controls();
        r.lang = db.settings.locale;
        r.interimResults = true;
        r.continuous = true;
        let error = "";
        r.onstart = () => {
          if (rec === r)
            feedback("Listening · Tap Stop when finished", "listening");
        };
        r.onresult = (e) => {
          if (rec !== r || !input.isConnected) return;
          input.value = [base, ...Array.from(e.results, (t) => t[0].transcript)]
            .filter(Boolean)
            .join(" ");
          input.oninput();
        };
        r.onerror = (e) => {
          if (rec !== r) return;
          error = ["not-allowed", "service-not-allowed"].includes(e.error)
            ? "Microphone access was denied. Allow it for this site or type instead."
            : e.error === "no-speech"
              ? "No speech detected. Try again."
              : "Dictation failed. Try Record note in Voice Mode or type instead.";
          feedback(error, "error");
        };
        r.onend = () => {
          if (rec !== r) return;
          rec = null;
          controls();
          feedback(
            error ||
              (input.value !== base
                ? "Review your message, then press Send."
                : ""),
            error ? "error" : "idle",
          );
        };
        r.start();
      } catch {
        rec = null;
        controls();
        feedback(
          "Cannot start dictation. Try Record note or type instead.",
          "error",
        );
      }
    },
  );
};
// Encode a short mono recording as 16 kHz PCM WAV for COCO's audio API.
async function wav(blob) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const pcm = audio.getChannelData(0),
      buf = new ArrayBuffer(44 + pcm.length * 2),
      view = new DataView(buf);
    const word = (offset, s) =>
      [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    const u32 = (offset, n) => view.setUint32(offset, n, true);
    const u16 = (offset, n) => view.setUint16(offset, n, true);
    word(0, "RIFF");
    u32(4, buf.byteLength - 8);
    word(8, "WAVEfmt ");
    u32(16, 16);
    u16(20, 1);
    u16(22, 1);
    u32(24, audio.sampleRate);
    u32(28, audio.sampleRate * 2);
    u16(32, 2);
    u16(34, 16);
    word(36, "data");
    u32(40, pcm.length * 2);
    pcm.forEach((value, i) =>
      view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true),
    );
    return new File([buf], "voice-note.wav", { type: "audio/wav" });
  } finally {
    await ctx.close();
  }
}
a.record = () => {
  if (v.busy || stopInput()) return;
  if (!canRecord())
    return feedback(
      "No browser microphone support. Type or attach an audio file instead.",
    );
  if (!supportsAudio) return feedback("Choose a model that accepts audio.");
  if (!db.settings.voice) return;
  requestMic(
    "audio",
    "Record up to 60 seconds locally. Stop and preview the note before sending. Gemini only receives audio when you press Send.",
    async () => {
      stopVoice();
      const session = {};
      clip = session;
      controls();
      feedback("Waiting for microphone permission…");
      try {
        session.stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1 },
        });
        if (clip !== session) {
          stopTracks(session);
          return;
        }
        const recorder = (session.recorder = new MediaRecorder(session.stream)),
          chunks = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        recorder.onerror = () => {
          if (clip === session) {
            stopVoice();
            feedback("Recording failed. Check your microphone.", "error");
          }
        };
        recorder.onstop = async () => {
          stopTracks(session);
          if (clip !== session) return;
          try {
            const file = await wav(
              new Blob(chunks, { type: recorder.mimeType }),
            );
            if (clip !== session) return;
            await attach([file]);
            if (clip === session)
              feedback("Voice note ready · Preview or send");
          } catch {
            if (clip === session)
              feedback(
                "Unable to attach this recording. Try again or check the attachment limits.",
                "error",
              );
          } finally {
            if (clip === session) {
              clip = null;
              controls();
            }
          }
        };
        recorder.start();
        feedback("Recording · Tap Stop to preview", "listening");
        try {
          meter(session);
        } catch {
          /* The recorder can run without an audio visualizer. */
        }
        session.timer = setTimeout(() => {
          if (clip === session) stopInput();
        }, 60000);
      } catch (e) {
        stopTracks(session);
        if (clip !== session) return;
        clip = null;
        controls();
        feedback(
          e.name === "NotAllowedError"
            ? "Allow microphone access in your browser or type instead."
            : "Microphone unavailable. Check your input device or type instead.",
          "error",
        );
      }
    },
  );
};
window.addEventListener("pagehide", stopVoice);
