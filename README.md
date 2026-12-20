# Coco.ai

COCO is a single-owner personal AI assistant with local memory, project workspaces, daily planning and optional Gemini chat. It runs on your computer. Local organization tools work without an API key.

[Setup](#quick-start) · [Workspaces](#using-the-workspaces) · [Device protocol](DEVICE.md) · [Privacy and recovery](SECURITY.md)

## Quick start

Install [Node.js](https://nodejs.org/) 22.13 or later and Git. Node.js 24 and Chrome are recommended. Run these commands in a terminal. Skip the first two lines if you already have a checkout open.

```powershell
git clone https://github.com/Chaitanya070/Coco.ai.git
cd Coco.ai
npm ci
npm start
```

Open [COCO](http://127.0.0.1:4310). Stop the process with Ctrl+C. Use one server process per data directory. Changes to client files require a new build. Running `npm start` builds automatically.

Choose **Set up COCO** or **Settings → General → Guided setup**. Setup resumes at your last saved step. A fresh installation starts with an empty owner name, Adaptive mode, multilingual replies, Asia/Kolkata, AMOLED and approval for every new memory.

1. Obtain a key from [Google AI Studio](https://aistudio.google.com/apikey). Never paste the key into a chat.
2. Store it in **Settings → AI connection** using **Save key** or **Save changes**. Alternatively copy `.env.example` to `.env` and set `GEMINI_API_KEY` before starting. A saved local key takes precedence. Removing it reverts to the environment.
3. Choose a preferred model. **Test connection** tries the candidate key without saving it, lists models and sends a short generation request to the selected model. This uses API quota and excludes your personal data and history. **Verified** means the model returned text. Click **Save changes** to persist the key and selection together. The picker distinguishes tested and untested models. Discovery is refreshed when you test the saved key. COCO retries transient HTTP 502, 503 and 504 responses once before streaming starts. If the model stays busy, use **Change model** beside the error and retry the draft. COCO never switches automatically.
4. Model-family capability checks are estimates. Review [model availability](https://ai.google.dev/gemini-api/docs/models) and [provider pricing](https://ai.google.dev/gemini-api/docs/pricing) before entering estimated per-million rates. Estimates omit unreported charges and can differ from bills.
5. Press Ctrl+K or Cmd+K to search. Use the arrows and Enter to choose a result. Ctrl+I or Cmd+I opens a chat. Escape stops generation. Shift+Enter adds a line. When Enter-to-send is off, use Ctrl+Enter or Cmd+Enter.

## Using the workspaces

- **Chat** supports Markdown, math, code copy, text or media attachments, cancellation, editing and branching. Editing and regenerating create a branch. Attachments go to Gemini for that turn. Stored history contains filenames only. Regenerating a media-dependent answer pauses for reattachment. Drafts in ordinary conversations stay in tab memory while navigating. Leaving a temporary conversation discards its draft. The sliders control memory, temporary mode and personality.
- **Memory Vault** stores facts, preferences, relationships, experiences, goals, decisions, routines, project knowledge and temporary context. Create a memory and check approval, or review suggestions from explicit phrases such as “I prefer” and “Remember that”. No inferred suggestion becomes active automatically. Imports require review. Full owner backup restore preserves existing approvals.
- **Review** finds pending, expired and conflicting entries. Duplicate comparison normalizes case and punctuation. Repeated titles or shared `key:topic` tags flag possible conflicts within a project and contact. To merge, edit the desired content, select the related entries to replace, and save. The latest approved entry for a shared topic tag takes precedence. Temporary context defaults to the end of the following day when no other expiry is set. These checks are heuristic and do not infer every contradiction. Avoid recording secrets. Credential detection is a safety net.
- **Inspect context** from the layers icon below an answer. The panel shows scores, selection reasons, profile fields, tool use, sources and an approximate text budget. The short-term context uses recent turns and a bounded local extract of older user topics. Media, model tokenization and tool exchanges can change actual usage. The vault excludes disabled, expired, unapproved or deleted entries. An original message, another saved note, profile field, exported backup or previously generated answer may independently contain the same fact. Remove those separately. A response already in progress can have received earlier context.
- **Projects** keep chats, notes, decisions, tasks, milestones and memories scoped by project ID. Global context can be used in a project. Cross-project lookup defaults off. Knowledge retrieval requires an explicit opt-in under Privacy. The library imports UTF-8 text and code up to 250 KB. PDFs can be sent as chat attachments. The local library does not parse PDFs.
- **Daily Intelligence** is calculated on demand in the configured time zone. It compares exact local due times for collisions, flags overdue work and detects milestones with no updates for the configured period. Priorities use due dates and priority. The evening review pre-fills completed and open work for editing. Use **Settings → Daily** to hide sections, disable suggestions or schedule morning and evening prompts. Browser reminders and routine prompts check every 30 seconds while this tab and server run. Sleeping devices, throttled tabs, blocked notifications and stopped processes can cause missed alerts. No external calendar or always-on service is assumed. Recurrences create the next occurrence on completion.
- **Communication** drafts three choices for review. The incoming message goes to Gemini. A saved draft also sends selected contact details. Temporary drafting omits the contact and skips local history. Reopening a saved draft keeps the contact available for refinements. Nothing is sent to a contact.
- **Voice Mode** accepts typed messages, browser dictation and voice notes when the browser supports microphone recording. Talk uses the browser’s speech service, which may process audio externally. Record note captures up to 60 seconds locally. Stop, preview and press Send to share it with Gemini. Switching workspaces cancels recording and stops playback. Navigating away from an active reply cancels that request in the app. A request already sent to Gemini may still count toward provider usage.
- **Tasks & Reminders** provides a New reminder shortcut. Set the due date and time, then turn on reminder alerts in Settings → Daily. When desktop notifications are unavailable, COCO shows alerts in the open app. The browser and server must be running.
- **Privacy** offers an optional passphrase lock, local backup and restore, history retention, and deletion. The lock gates local web API access. It does not encrypt disk contents or revoke paired devices. Protect the Windows account and backups. Keep the passphrase safe. Temporary chat skips persistent history, profile, document retrieval and vault access, and clears on leaving the chat. It still uses configured personality, language, time zone, model and Gemini’s provider-side processing. Do not include secrets in prompts or persona instructions.
- **Offline** caches only the public PWA shell. The server must be running to read owner records. Internet access is necessary for Gemini. The web server accepts loopback requests only. Mobile layouts are available in narrow windows and emulated viewports. The device API is separate and does not expose the web UI to a phone.

## Storage and architecture

`data/owner.json` is a versioned owner snapshot. `data/private.json` stores a passphrase verifier, hashed device tokens and optional key configuration. Windows protects saved keys using CurrentUser DPAPI through Windows PowerShell and migrates legacy local keys on launch. Other systems use file permissions with plaintext local key storage. Prefer a process environment variable when local key storage is unsuitable. Owner records and exports are unencrypted. Both are ignored by Git, outside public routes and written through validated, serialized temporary-file replacements. Single-file owner writes keep related records together. The implementation targets personal-scale datasets. For large collections move the repository to SQLite and index the review and keyword queries. Retention applies at startup and before owner API access. A rollback journal protects changes involving both snapshots. Backups exclude credentials. Restore validates the owner schema and replaces current owner data. Owner snapshots and restores are capped at 64 MiB. Normal request bodies are limited to 12 MiB. Download and validate a backup before a reset or restore. Read [recovery steps](SECURITY.md) before migrating.

| Phase | Main files | Verification and next step |
| --- | --- | --- |
| Foundation | public, build.js, client/app.js, client/chat.js, server/app.js, server/gemini.js | Browser rendering and SDK transport fixture. Verify with your real key. |
| Personalization | client/settings.js, server/schema.js, server/lock.js, server/repository.js | Restart, wizard, lock and theme checks. Review profile sharing. |
| Context | server/memory.js, server/context.js, server/tools.js | Lifecycle, tool validation, ranking and scope tests. Review personal suggestions. |
| Productivity | client/workspace.js, server/records.js, server/daily.js | Time-zone, recurrence, conflict and task flows. Configure alerts. |
| Accessibility and PWA | client/style.css, client/orb.js, public/service-worker.js | Desktop, tablet, reduced motion and mobile viewport checks. Verify speech, notifications, installation and native keyboard on the target browser. |
| Hardware | server/devices.js, [device protocol](DEVICE.md) | HTTP handler tests with isolated fixtures. Validate certificates, Wi-Fi and actual audio on the ESP32-S3 before use. |

## Verification

```powershell
npm test
npm run test:ui
```

UI tests use installed Chrome through Playwright. Set `$env:BROWSER='msedge'` to use Edge instead. The tests create isolated temporary records and local fixture replies. Screenshots are written to the ignored `.test-screens` folder. Automated tests use no paid provider requests. No hardware is required. The browser suite includes 24 regression checks for navigation, forms, privacy, reminders, math, model controls, attachments and offline startup. See the [release checklist](PLAN.md).
