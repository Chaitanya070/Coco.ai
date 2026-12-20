# COCO pocket interface · v1

The optional ESP32-S3 is a network client. COCO owns the profile, personality, conversations and memory. The board needs power, Wi-Fi, a reachable running COCO server and, for generation, a working Gemini connection on that server. A shared hotspot alone does not guarantee client-to-client routing. Neither the board nor a queued request can contact an offline backend.

## Enable the dedicated listener

1. Connect the computer and board to a trusted router or mobile hotspot. Identify the computer’s LAN address and reserve it if possible. If the hotspot isolates clients, use a network that permits local communication.
2. Provision a server certificate with a subject alternative name matching the chosen host name or address. Keep the PEM private key outside the project and public folders. Provision the trusted CA on the board, check the host name and synchronize its clock before TLS. Never disable certificate verification.
3. Set the following in the computer’s private `.env` using your actual address and files.

```dotenv
COCO_DEVICE_HOST=192.168.1.10
COCO_DEVICE_PORT=8443
COCO_TLS_CERT=D:/private/coco-server-chain.pem
COCO_TLS_KEY=D:/private/coco-server-key.pem
```

4. Restart with `npm start`. Restrict inbound firewall access to the intended local network and port. Do not forward ports to the internet. The listener uses HTTPS with TLS 1.2 or later. The local owner interface stays on loopback. Remove `COCO_DEVICE_HOST` and restart to disable hardware access.
5. In **Settings → Devices**, choose **Pair ESP32**, name the device and select the minimum permissions. Transfer the one-time pairing code over a trusted provisioning channel such as USB. It expires after two minutes. Creating another code replaces the previous one. A device starts with text access only.

## Wire format

Use UTF-8 JSON with `Content-Type: application/json`. The base URL is `https://<verified-host>:8443/v1`. Except for pairing, send `Authorization: Bearer <device-token>` with every request. Keep tokens out of URLs and logs. Store the token using protected device storage such as encrypted NVS. The server keeps a digest of the token. Tokens expire in 30 days. Re-pair to replace them. The owner can revoke a device or change its permissions at any time.

| Method and path | Request and response |
| --- | --- |
| POST /pair | Send `{"code":"<one-time-code>"}`. HTTP 201 returns id, token, expires and permissions. Store the token immediately. |
| GET /status | Returns device id, expiration, server time and whether a provider key is configured. This does not verify Gemini availability. The owner sees the device’s most recent authenticated contact since server start. |
| GET /settings | Returns assistant name, language, time zone, personality mode, permissions, memory and audio availability. Owner name requires profile access and field sharing. Project IDs and titles require project access. Refresh after reconnection. |
| POST /requests | Submit the text or audio envelope below. HTTP 202 returns requestId and status. Only one generation per device runs at once. |
| GET /responses/{requestId} | Returns pending, complete with session and text, or failed with an error. Responses are scoped to the paired device. |
| GET /notifications | Requires notifications permission. Returns up to 12 open local reminders. Project reminders require project access. This is pull-based. |

### Text request

```json
{
  "requestId": "3cdc7e6f-124e-445a-90ef-5c650fe09bf2",
  "text": "Give me two ideas for my next study session."
}
```

Generate a fresh UUID v4 for each new interaction. Omit session for a new conversation. Include the previous complete response’s `session` UUID to continue. A project UUID is optional on the first request and requires permission. The server binds later turns to that conversation’s project. The board cannot open unrelated web sessions.

### Audio request

```json
{
  "requestId": "ff378690-7ba5-4be4-a759-29e510ee7058",
  "audio": {"mime": "audio/wav", "data": "<standard base64 WAV file>"}
}
```

Send a complete WAV or MP3 file, including its header. Supported MIME types are `audio/wav` and `audio/mpeg`. Send at most 6,000,000 base64 characters and use much smaller clips on constrained boards. Check audio capability and permission first. A text prompt alongside audio also requires text permission. Responses are UTF-8 text. Speech playback would require device-side synthesis or another authorized audio service. No live audio socket or independent model runs on the board.

### Retry and synchronization

- Poll after about one second. Back off with jitter to 2, 4, 8 and at most 30 seconds on transport failures. Honor Retry-After on HTTP 429. Restore Wi-Fi and verify TLS before retrying. Display offline state and let the owner discard unsent data. Avoid writing raw audio to flash.
- On an ambiguous submission, poll the same UUID before resending. Replay the identical envelope with the same ID only within the live server’s 15-minute job window. Reusing it with different content returns 409. The response cache is in RAM. After a restart or cache expiry, resubmitting the identical request can recover a completed reply from retained device history if the same permission set is still active. The board cannot recover an uncommitted result or a deleted conversation. After a 404 with uncertain completion, check saved web history and ask the owner before creating a fresh request that might incur another charge.
- HTTP 401 requires a fresh pairing. For 403, stop and inspect permissions. For 400 or 413, correct the payload. Revoke lost devices. Revocation cancels pending local jobs and drops cached responses. A provider request already transmitted may still be billed.
- Memory synchronization happens on the server at each request. It requires device memory permission and owner memory settings. The device never downloads the vault or provider key. Device conversations appear in the owner’s history. Approval and corrections stay in the web application. Hardware cannot execute reminder changes or access arbitrary files.
- The app lock only protects the local web interface. Revoke devices separately before changing ownership or restoring data. The protocol and backend are implemented here. Board firmware, Wi-Fi provisioning and certificates are deployment responsibilities.
