This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

---

## AI Chatbot (Claude)

A grounded, tool-calling assistant (web widget + WhatsApp) that answers customer questions in Arabic (Gulf dialect + Arabizi) and English using **live data only** — availability, pricing (incl. promotions and the Khareef gate), buildings and photos all come from the same functions the website itself uses. Admin panel at `/{locale}/admin/chatbot`.

### Environment variables

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Anthropic API key (required) |
| `AI_MODEL` | Claude model id. Default: `claude-opus-4-8`. Swap without redeploying code (e.g. `claude-haiku-4-5` to cut cost) |
| `WHATSAPP_ACCESS_TOKEN` | Existing — WhatsApp Cloud API token (also used by task notifications) |
| `WHATSAPP_PHONE_NUMBER_ID` | Existing — WhatsApp Cloud API phone number id |
| `WHATSAPP_VERIFY_TOKEN` | New — any random string; must match the webhook "Verify token" in Meta |
| `WHATSAPP_APP_SECRET` | New — Meta App secret, used to verify webhook signatures |
| `EMAIL_FROM` / `RESEND_API_KEY` | Existing — reused for escalation email notifications |
| `NEXT_PUBLIC_BASE_URL` | Existing — used to build property links the bot shares |
| `NETSUITE_CHATBOT_RESTLET_URL` | New — external URL of the `netsuite/sl_chatbot.js` Suitelet. When set (with `NETSUITE_M2M_TOKEN`), unit availability comes from NetSuite in real time and the bot can create reservations + send SmartPay payment links. When unset, the bot falls back to website-side availability |
| `NETSUITE_PUR_REQ_API_URL` | New — external URL of the Purchase Request API Suitelet, used by the admin Purchase Requests page (supervisor approval step). The URL already carries `script`, `deploy`, `compid` and `ns-at`; the client appends the action parameters and the `token`. When unset, the page shows a "not configured" state instead of failing |
| `NETSUITE_M2M_TOKEN` | Existing — also authenticates the chatbot Suitelet calls (`custscript_nass_chatbot_token`) and the Purchase Request API |
| `NETSUITE_PUR_REQ_NOTIFY_SECRET` | New — shared secret for `POST /api/netsuite/purchase-request-notify` (purchase request WhatsApp notifications), sent by NetSuite in the `x-netsuite-secret` header. Its own secret, separate from `NETSUITE_INBOUND_SECRET`, so one leaking cannot be replayed against the payment-link endpoint. Set the same value in the NetSuite deployment parameter on `customdeploy_ns_ue_pur_req`. Unset → the endpoint fails closed with 401 |

### NetSuite live availability + auto reservations

With the Suitelet deployed (see `netsuite/README.md` → Chatbot Suitelet):

- `search_units` / `check_availability` query NetSuite per (building, unit type, date range) — the bot never offers a unit a receptionist already reserved in NetSuite. Chatbot soft holds are still subtracted on top.
- `create_reservation` (bot tool): after the customer explicitly confirms unit, dates, name and phone, the bot creates the reservation in NetSuite (NetSuite picks a free unit of that type), generates a SmartPay payment link via the existing payment-link machinery, and sends it in the chat. The reservation is confirmed when the customer pays — the existing SmartPay webhook then syncs the payment back to NetSuite. Each reservation also appears as a lead in `/admin/chatbot/leads` and the link in `/admin/netsuite-payments`.
- Guardrails: the tool refuses when price quoting is disabled, when the building has no `netsuiteId` mapping, when dates can't be priced online (Khareef gate), or when NetSuite reports no free unit — in every case the bot offers the call center instead.

### Architecture

- `lib/ai/provider.ts` — Anthropic Messages API wrapper (model via `AI_MODEL`).
- `lib/chatbot/agent.ts` — shared orchestration: history + live config + tool loop (max 5 iterations) + persistence. Same core for web, playground and WhatsApp; only transport differs.
- `lib/chatbot/tools.ts` — 8 zod-validated tools reusing `checkUnitAvailability`, `calculateBookingPrice`, promotions queries. Soft holds (30 min) reduce availability in chatbot answers only — the public checkout flow is untouched.
- `app/api/chatbot/web` — public streaming endpoint (ND-JSON) + widget bootstrap. Rate-limited per session (8/min, 150/day) via DB counts.
- `components/chatbot/ChatWidget.tsx` — floating widget mounted site-wide in `app/[locale]/layout.tsx` (RTL-aware, hidden on admin pages, hidden when the bot is disabled in config).
- Data: `ChatbotConversation/Message/Lead/Config/Hold` Prisma models; RLS enabled deny-all (`prisma/sql/chatbot_rls.sql`) so Supabase anon/PostgREST cannot touch them.

### Editing the bot's behavior (no redeploy)

`/{locale}/admin/chatbot/config` (managers only): system prompt/persona, tone, business rules, escalation triggers, canned replies, contact numbers, widget greetings, **Show prices** toggle (off = bot never quotes prices, directs to call center) and the master **Enabled** switch. Changes go live within ~1 minute. Grounding/safety rules are hardcoded in `lib/chatbot/prompt.ts` and cannot be weakened from the admin.

Test changes in `/{locale}/admin/chatbot/playground` before customers see them.

### WhatsApp webhook setup (Meta)

1. In Meta for Developers → your app → WhatsApp → Configuration, set the callback URL to `https://www.nassayem.com/api/chatbot/whatsapp` and the Verify token to the value of `WHATSAPP_VERIFY_TOKEN`, then click Verify.
2. Subscribe to the `messages` webhook field.
3. Ensure `WHATSAPP_APP_SECRET` matches the App secret (App settings → Basic) — inbound requests are signature-checked.

Inbound customer messages open WhatsApp's 24-hour customer-service window, so the bot replies with free-form messages (no templates needed).

---

## Purchase Requests (supervisor approval)

Employees submit purchase requests from a NetSuite Suitelet. The approval chain is **Supervisor → Accounts → General Manager**. Supervisors have no NetSuite access, so the **supervisor step happens on this website**, at `/{locale}/admin/purchase-requests`; Accounts and the GM approve inside NetSuite.

The website never writes to NetSuite directly — every read and write goes through the already-deployed Purchase Request API Suitelet (`NETSUITE_PUR_REQ_API_URL`, authenticated by `NETSUITE_M2M_TOKEN` as a `token` query parameter).

- **Access**: `SUPERVISOR` and `MANAGER` only, for **all buildings** — the same way `getBuildingScopeFilter` treats both roles. Enforced server-side in the page, the Server Action and the photo proxy (`lib/purchaseRequestAccess.ts`), not just in the sidebar.
- **Tabs**: Pending (default) / Approved by me / Rejected / All. "Approved by me" is answered from the website's own `PurchaseRequestDecision` log rather than paging NetSuite.
- **Decisions**: approve (optional note) moves the request to `pending_accounts`; reject (reason required) sets `rejected` with `rejectedStage = "supervisor"`. Only valid while the request is `pending_supervisor` — if someone else acted first, NetSuite answers `INVALID_STATUS` and the UI says so and reloads.
- **Photo**: private in the NetSuite File Cabinet, so it is proxied through `/api/admin/purchase-requests/[id]/photo` behind the same role check. The browser never sees the Suitelet URL or token.
- **Notifications**: NetSuite fires a user event on every status change (the supervisor decisions here included, since they are saved through the NetSuite API) and POSTs one event to `/api/netsuite/purchase-request-notify`, which sends the matching Arabic WhatsApp template. Nothing is sent from the supervisor decision action, or people would be messaged twice. The endpoint is authenticated by **its own** secret, `NETSUITE_PUR_REQ_NOTIFY_SECRET` (set on the NetSuite deployment `customdeploy_ns_ue_pur_req`) — deliberately not the payment-link endpoint's `NETSUITE_INBOUND_SECRET`, so neither secret can be replayed against the other endpoint. The same endpoint also sends `ns_spend_request_rejected` for spend requests; that one answers 400/502 with the error when its single message cannot be sent, where the purchase request events always answer 200 with `{ sent, failed }`.
- **Audit log**: `PurchaseRequestDecision` records every successful decision (request id + number, decision, note, `AdminUser`, timestamp). NetSuite is written first (it is the system of record); a failure to write the local row is logged, never surfaced as a failed approval.

### Architecture

- `lib/netsuite.ts` — `callNetsuiteSuitelet` / `callNetsuiteSuiteletJson`: the shared transport for every outbound Suitelet (GET only, `token` in the query, **never** an `Authorization` header, 20 s timeout, `redirect: "follow"`). The chatbot RESTlet helper delegates to it.
- `lib/netsuitePurchaseRequests.ts` — typed `listPurchaseRequests`, `getPurchaseRequest`, `fetchPurchaseRequestPhoto`, `decidePurchaseRequest`. Server-only: it reads the M2M token.
- `app/actions/purchaseRequests.ts` — the only place that calls `decide`. The NetSuite `decide` action is a **GET that changes data**, so it must only ever run from an explicit button click — never a page render, link or prefetch.
- `components/admin/purchase-requests/` — list, filters and detail drawer (header data, attachment, item lines, approval timeline, approve/reject dialogs). Arabic (RTL) and English.

WhatsApp notifications to supervisors about new requests are a later phase (pending template approval); `app/actions/purchaseRequests.ts` marks the hook point.
