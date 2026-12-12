# Lobby traffic and cost controls

The nightly Worker enforces room allowances. Production counts how often rooms would go over them
(`ROOM_LIMITS = "observe"`). The edge, per-socket and admission checks apply in both environments.
Release the Worker and game clients together after active games finish. The /session/ protocol
requires updated clients on every platform. Old clients cannot create, join or resume rooms.
Invite codes and the saved ownership keys on the default service stay the same.

Locked games use OPAQUE with a fresh registration for each hosted session. The host checks a
one-use proof before admitting each player. No room password travels over the connection.
The first WebSocket message carries the owner key or reconnect token. Only hashes of these
credentials are stored by the Worker. Tokens last 24 hours, rotate on every reconnect and
refresh after 12 hours of play. A disconnected player still has only 45 seconds to return.
Use HTTPS for custom services. Plain HTTP is supported only on localhost and 127.0.0.1.

## Check a rollout

- Run `node tools/test-lobby-limits.mjs`, `node tools/test-net-admission.mjs` and
  `node tools/test-relay-budget.mjs` from the web project. From this folder, validate both
  configurations with `npx wrangler deploy --dry-run` and `npx wrangler deploy --dry-run --env production`.
- Check Workers Analytics for HTTP 429 responses. The binding allows 120 requests per minute
  per address, location and category (list, hall, host, join, resume). Each environment needs
  a distinct rate limit namespace within the Cloudflare account. Check for collisions before release.
- In Workers Logs, filter for `lobbyTotals`. These are approximate activity counters per running
  instance, emitted on activity at most once per minute. Restarts and hibernation may lose samples.
  Invocation logs are disabled. Keep request URLs, player information and message bodies out of logs.
- Watch `rooms`, `joins`, `resumes`, `admissions`, `deliveries` and `waitingBytes`, `playBytes`,
  `transferBytes`. Bytes count each recipient of a relay message. Direct connections bypass these
  counters. The Worker advertises relayGroups to hosts. Shared turns use one host message with
  a list of relay recipients. Every delivered copy counts toward the room budget. Split transfers
  and messages queued behind them keep their per-player pacing. Older Workers use individual sends. Check `senderLimit`, `hallLimit`, `pendingRejected` and `sendError` when investigating interruptions.
- Before enabling production enforcement, check `waitingLimit`, `playLimit` and `transferLimit`
  during full rooms, large mod saves, resyncs, hot joins and reconnects. Tune the allowances in
  `src/relay.js` if normal games reach them. In enforcement mode a room overrun closes the sending
  socket with code 4012. Set `ROOM_LIMITS` back to `"observe"` and redeploy to stop enforcing room limits.

## Billing

Use Cloudflare Billing → Billable Usage to check Workers requests, Durable Object duration and
requests, and shared log ingestion and storage. Set email budget alerts there for the account
owner's chosen usage thresholds. These settings are account-wide and separate from deployment.
Leave automatic spending limits unchanged to avoid interrupting matches. No external monitoring
service, scheduled polling or metrics database is required.
