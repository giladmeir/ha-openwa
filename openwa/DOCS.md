# WhatsApp Bridge (whatsapp-web.js)

Connects Home Assistant to WhatsApp using [`whatsapp-web.js`](https://github.com/pedroslopez/whatsapp-web.js)
and bridges everything over MQTT. Lets you **send** WhatsApp messages from HA and **receive**
incoming messages as triggers.

> ⚠️ This drives *WhatsApp Web* through a headless browser linked as a companion device to a real
> WhatsApp account. It is unofficial automation — there is a small risk of your number being
> flagged. A secondary/dedicated number is recommended. Needs ~1 GB RAM (Pi 4/5 recommended).

## Requirements

- The **Mosquitto broker** add-on installed and started.
- The **MQTT** integration configured in Home Assistant (Settings → Devices & Services → MQTT).

## Configuration

| Option | Default | Description |
| --- | --- | --- |
| `session_id` | `ha` | Session name; the WhatsApp login is persisted under `/data`. |
| `base_topic` | `openwa` | MQTT base topic. |
| `discovery_prefix` | `homeassistant` | MQTT discovery prefix (match your MQTT integration). |
| `user_agent` | `""` | Optional browser user-agent override. Leave empty to use the library default. |
| `chromium_args` | `--no-sandbox,--disable-dev-shm-usage` | Comma-separated Chromium flags. `--no-sandbox` is required to run headless Chromium as root in the container. |
| `web_version` | `""` | Optional WhatsApp Web version to pin (e.g. `2.3000.1023204347-alpha`) from the wa-version cache, if the live version ever breaks. Empty = use live. |
| `self_command_prefix` | `""` | If set, messages **sent by the linked account** (e.g. the owner typing in a family group, or "message yourself") that start with this word are also forwarded to HA. Enables controlling HA from the same phone. Empty = only forward messages received from others. |
| `self_poll_seconds` | `4` | How often (seconds) to poll for owner-sent commands, since WhatsApp multi-device doesn't reliably emit events for messages sent from the linked phone. `0` disables polling. Only used when `self_command_prefix` is set. |
| `poll_chat_ids` | `""` | Comma-separated chat ids to poll for owner commands (e.g. the family group `1203...@g.us` and/or your self-chat `<number>@c.us`). Recommended — whole-account scanning is unreliable in current WhatsApp Web. Empty = best-effort scan of all chats. |
| `http_api_enabled` | `false` | Enable the HTTP connector, authenticated exclusively with Home Assistant access tokens. |
| `ha_auth_url` | `http://homeassistant:8123` | Internal Home Assistant Core URL used to validate caller tokens. Do not use a public URL that redirects to a login portal. |
| `default_send_to` | `""` | Default chat id the HTTP API sends to when a request omits `to` (e.g. your group `1203...@g.us`). |
| `protocol_timeout` | `120000` | Puppeteer CDP timeout (ms). Raise if Chromium is slow to respond and you see `Network.enable timed out`. |
| `pairing_timeout_seconds` | `180` | Maximum time to connect, including QR pairing. On timeout, Chromium closes and requires an explicit add-on restart. |
| `create_retries` | `3` | Maximum retries after startup errors. Pairing timeouts are not retried automatically. |
| `log_level` | `info` | Add-on log level. |

## First run — link your phone

1. Start the add-on, then click **Open Web UI** (or the **WhatsApp** item in the sidebar).
2. A QR code is shown on that page. On your phone: **WhatsApp → Settings → Linked Devices → Link a Device**, then scan it.
3. The page refreshes the code automatically and shows **✅ Connected** once linked.
4. The session is saved to `/data`, so you only scan once (survives restarts/updates).

Startup is manual by default. If you do not scan within the pairing timeout, the
browser is closed to avoid indefinite unauthenticated Chromium resource use.
Restart the add-on when ready to link. Existing saved sessions are not deleted.

> The QR is shown in the Web UI (not spammed into the logs), so the add-on stays quiet and
> doesn't flood the Supervisor log stream.

The add-on auto-creates two entities via MQTT discovery:

- `binary_sensor.whatsapp_bridge` — connectivity (on = linked & online).
- `sensor.whatsapp_last_message` — last received message; attributes hold `from`, `sender`,
  `body`, `chatId`, `isGroup`, etc.

## Sending a message from Home Assistant

Publish JSON to `openwa/send`:

```yaml
service: mqtt.publish
data:
  topic: openwa/send
  payload: >
    {"to": "15551234567", "message": "Hello from Home Assistant!"}
```

- `to` — phone number **with country code, no `+`/spaces** (e.g. `15551234567`), or a full
  chat id (`15551234567@c.us` for a person, `<id>@g.us` for a group).
- Send an image instead of text with `{"to": "...", "image": "<url or base64>", "caption": "..."}`.

A ready-made **Send WhatsApp** script (fields: `target`, `message`) is created for you, so you can
also call `script.send_whatsapp`.

## Receiving messages / triggering automations

Every incoming message is published to `openwa/message`. Trigger example:

```yaml
alias: WhatsApp command - lights on
trigger:
  - platform: mqtt
    topic: openwa/message
condition:
  - condition: template
    value_template: "{{ trigger.payload_json.body | lower == 'lights on' }}"
action:
  - service: light.turn_on
    target: { entity_id: light.living_room }
```

`trigger.payload_json` fields: `from`, `chatId`, `sender`, `body`, `type`, `isGroup`, `timestamp`, `id`.

## HTTP send API (connector / proxy for external services)

Set `http_api_enabled: true` and `default_send_to` to your WhatsApp group ID.
The connector exposes port **8098** on the local network and requires a valid
**Home Assistant access token** on every request. It validates the token directly
against your local Home Assistant Core `/api/` endpoint; no Firebase project or
shared API key is needed. If HA cannot validate a token, nothing is sent.

- **Endpoint:** `POST http://<home-assistant-host>:8098/api/send`
- **Auth:** header `Authorization: Bearer <HOME_ASSISTANT_ACCESS_TOKEN>`.
- **Body (JSON):**
  - `message` — text to send (or use `image`)
  - `to` — optional chat id; falls back to `default_send_to`
  - `image` — optional URL or base64; `caption`, `filename`, `mimetype` optional
- **Responses:** `200 {ok:true,chatId}`; `401` missing/invalid token; `400` bad body;
  `413` body over 5 MiB; `503` HA authentication unavailable or WhatsApp disconnected;
  `502` WhatsApp send failed. Success means the WhatsApp client accepted the send,
  not that the recipient read it.

### Calling from another service

Use a Home Assistant long-lived access token from the service user's profile,
or an existing unexpired HA OAuth access token. Keep it in the external service's
secret store. HA tokens retain their normal HA permissions; this connector does
not turn them into send-only credentials. Any user whose token HA accepts can send.

```bash
curl -X POST http://homeassistant.local:8098/api/send \
  -H "Authorization: Bearer $HA_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message": "Deploy finished"}'
```

Use `to` to override the default target, for example:

```bash
curl -X POST http://homeassistant.local:8098/api/send \
  -H "Authorization: Bearer $HA_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"to": "15551234567", "image": "https://example.com/chart.png", "caption": "Daily report"}'
```

Version 0.8.0 removes static-key and Firebase authentication. Existing `api_key`
and `firebase_*` settings must be removed when upgrading; neither remains a bypass.
Enable `http_api_enabled` explicitly. MQTT sending is unchanged.

Keep the connector on your trusted LAN or private VPN. HTTP does not encrypt the
HA token; use HTTPS through a trusted reverse proxy for access over other networks.
