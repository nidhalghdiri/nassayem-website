# Voice bridge — WhatsApp calls ⇄ ElevenLabs agent

Answers WhatsApp Business calls to the Nassayem number with the ElevenLabs agent
(NassayemBot). Meta's calls use WebRTC media (ICE + DTLS-SRTP + Opus), which the
ElevenLabs SIP trunk can't handle, so this small service terminates the WebRTC
leg itself (aiortc) and streams audio to the agent's WebSocket.

```
Guest → WhatsApp → Meta "calls" webhook → nassayem.com/api/chatbot/whatsapp
      → POST {bridge}/meta/calls → aiortc answers (Graph API pre_accept/accept)
      ⇄ ElevenLabs agent WebSocket (same prompt + /api/voice/tools/* server tools)
```

## Server requirements

- Linux VPS with a **public IPv4** and **UDP open** (WebRTC uses random UDP ports).
  PaaS without UDP (Vercel, Railway, Render) won't work.
- A DNS name pointing at it (e.g. `voice.nassayem.com`) for HTTPS (Caddy gets the
  certificate automatically; ports 80/443 open).
- Docker + Docker Compose.

## Deploy

```bash
git clone … && cd nassayem-website/voice-bridge
cat > .env <<'ENV'
WHATSAPP_ACCESS_TOKEN=…
WHATSAPP_PHONE_NUMBER_ID=701862303001191
ELEVENLABS_API_KEY=…
ELEVENLABS_AGENT_ID=agent_9101m8tgp7z2fn8rpkh51p4b8srt
VOICE_BRIDGE_SECRET=…   # same value as VOICE_TOOLS_SECRET on Vercel
ENV
BRIDGE_DOMAIN=voice.nassayem.com docker compose up -d --build
curl https://voice.nassayem.com/health
```

## Switch calls on / off

- Bridge URL: `ChatbotConfig` key `voice_bridge_url` (e.g. `"https://voice.nassayem.com"`).
  Empty/missing → the website doesn't forward calls.
- Meta settings (`POST /{phone_number_id}/settings`): `calling.sip.status` must be
  **DISABLED** (Graph API calling), and `call_icon_visibility` `DEFAULT` to let
  guests call (`DISABLE_ALL` hides the button).

## Local test

`python bridge.py` with the env above, exposed through an HTTPS tunnel, and
`voice_bridge_url` pointed at the tunnel.
