# Running COCO privately

COCO is a single-user desktop application. Run a single server per data directory. Keep the web listener on loopback. Do not forward its port or deploy the app as a public website. The optional hardware listener needs a separate trusted TLS setup described in [DEVICE.md](DEVICE.md).

## Before sharing a checkout

* Keep `data/`, local environment files, backups, screenshots, certificates, keys and logs off GitHub. Check staged changes before publishing.
* Use a separate Gemini key for this application. Test a candidate in Settings, save the replacement and revoke an exposed old key in [Google AI Studio](https://aistudio.google.com/api-keys).
* The web lock controls access through the app. Protect the operating system account, storage and backups separately. Review paired devices after a restore. Locking the browser leaves device authorizations active.
* Never include private records, prompts, device pairing codes, credentials or provider responses in public issue reports. Use synthetic reproductions and redact screenshots.

## Recovery

Stop the server before making a filesystem copy. Preserve the entire data directory, including a transaction file if present. Restarting recovers interrupted two-file updates. A normal JSON backup contains user records, preferences and history. It excludes keys, web lock and device credentials. Restore only trusted exports and keep a separate verified backup before replacing data.

If startup rejects corrupt records, keep the original directory intact. Start a clean checkout in another directory, restore a known-good owner export through Privacy, inspect counts and reconfigure the provider and app lock there. A Windows-protected key is tied to the original user context. Do not publish or upload the original data files.
