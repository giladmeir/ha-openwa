# Home Assistant add-on: WhatsApp Bridge

A Home Assistant add-on repository that connects Home Assistant to **WhatsApp** using
[`whatsapp-web.js`](https://github.com/pedroslopez/whatsapp-web.js), bridged over **MQTT**.
Send WhatsApp messages from HA and receive incoming messages as automation triggers.

## Installation

1. In Home Assistant: **Settings → Add-ons → Add-on Store → ⋮ → Repositories**.
2. Add: `https://github.com/giladmeir/ha-openwa`
3. Install **WhatsApp Bridge**, then start it and click **Open Web UI** to scan the QR code.

Requires the **Mosquitto broker** add-on and the **MQTT** integration.

External services can send through `POST :8098/api/send` using a Home Assistant
access token when `http_api_enabled` is enabled. No Firebase setup is required.
Startup is manual; QR pairing times out after three minutes by default to avoid
leaving an unauthenticated Chromium session running indefinitely.

See [openwa/DOCS.md](openwa/DOCS.md) for full usage (sending, receiving, discovery entities).

## Add-ons

| Add-on | Description |
| --- | --- |
| [WhatsApp Bridge](openwa) | whatsapp-web.js ↔ Home Assistant over MQTT (send + receive). |

## Disclaimer

This uses unofficial WhatsApp Web automation. Use at your own risk, preferably with a
secondary number. Not affiliated with or endorsed by WhatsApp/Meta.
