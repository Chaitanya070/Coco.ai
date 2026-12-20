# Release checklist

Run these checks on disposable data before distributing a new version.

For optional GitHub Actions checks, review [the CI example](docs/ci-example.yml) and install it as `.github/workflows/test.yml` using an account with workflow permissions. The example is inactive by default.

1. Install from the committed lockfile using Node.js 24 and run `npm test`. The fixtures cover storage recovery, large imports, Gemini transport, redaction, memory permissions, daily planning and device access.
2. Run `npm run test:ui` with Chrome installed. Check desktop and tablet navigation, mobile composer, voice fallback, privacy and failed settings changes. Screenshots stay in the ignored test directory.
3. Run `npm start` with an empty data directory. Verify setup and a local task before configuring Gemini. Exercise test connection, save, restart, streamed chat and media using your own key.
4. Export a disposable backup, restore it in a separate clean instance and compare record counts. Confirm no provider credentials appear in the export.
5. Verify the installed PWA, system keyboard, microphone, speech voices and notifications on the intended target. Browser emulation covers a subset of these checks.
6. If enabling hardware, follow [DEVICE.md](DEVICE.md) on a trusted network. Verify router and hotspot reconnection, server outage, revocation and no duplicate saved turns.
7. Check tracked files for credentials, logs, backups and personal data. Keep the web server private. Publishing the source does not run a hosted COCO service.
