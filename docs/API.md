# Jaago API, for AI assistants and scripts

Two ways in: the **MCP server** (for Claude and other MCP assistants) and the plain **REST API**.
Both use an API key you create in the app under **You → AI assistants**.

## Keys

* Keys look like `jg_live_…` and are shown once. The server stores only a hash.
* Scopes: `alarms:read`, `alarms:write`, `wake:ring` (ring your devices now), `links:read`.
* Revoke any key in the app; it stops working at once.
* Send it as `Authorization: Bearer jg_live_…`.

## MCP (Claude Desktop, Claude Code, any MCP client)

`packages/mcp/jaago-mcp.mjs` is a single file with no dependencies (Node 18+).

```json
{
  "mcpServers": {
    "jaago": {
      "command": "node",
      "args": ["/path/to/jaago-mcp.mjs"],
      "env": { "JAAGO_URL": "https://your-jaago-server", "JAAGO_KEY": "jg_live_..." }
    }
  }
}
```

Tools:

| Tool | What it does |
|---|---|
| `list_alarms` | Every alarm with its time, days, sound, mission and next ring |
| `upcoming_alarms` | The next rings across all alarms, soonest first |
| `set_alarm` | New alarm. Time as `6:30`, `6:30 am` or `18:30`; days as `weekdays`, `weekends`, `daily`, a list like `mon, wed` or a single `date` |
| `update_alarm` | Change any field of one alarm, or turn it on or off |
| `skip_next` | Skip the next ring only (call again to undo) |
| `delete_alarm` | Remove an alarm |
| `ring_now` | Ring the user's devices right now, with an optional message and mission |
| `list_sounds` | The built-in sounds and what each is like |

Assistants can't create wake links, change your password or delete your account: those
stay in the app.

## REST

Base URL is your server. All bodies are JSON. Times are Unix milliseconds unless named `time`
(`HH:MM`, in the alarm's own time zone).

### Alarms (`alarms:read` / `alarms:write`)
| Method | Path | Notes |
|---|---|---|
| GET | `/v1/alarms?since=<ms>` | Changes since a sync point |
| GET | `/v1/alarms/upcoming` | Next rings |
| GET | `/v1/alarms/:id` | One alarm |
| POST | `/v1/alarms` | Create. Fields below |
| PUT / PATCH | `/v1/alarms/:id` | Replace / change some fields |
| POST | `/v1/alarms/:id/skip` | Toggle "skip next" |
| DELETE | `/v1/alarms/:id` | Delete |

Alarm fields: `label`, `time`, `tz`, `repeat` (0 = Sunday … 6), `date` (`YYYY-MM-DD`, for a
one-off), `enabled`, `sound`, `volume` (0.1–1), `rampSeconds`, `overrideSystemVolume`,
`vibrate`, `snooze { enabled, minutes, maxCount, shrink }`, `missions` (up to 3 of `math`,
`typing`, `memory`, `tiles`, `qr`, `photo`, `shake`, `steps`, `squat`, each with a
difficulty and count), `wakeCheck`.

### Ring now (`wake:ring`)
`POST /v1/ring` with `{ "message": "Get up", "sound": "rooster", "useMission": true }`.
Every signed-in device rings at once over its live connection.

### Wake links (no account needed for the friend)
| Method | Path | Notes |
|---|---|---|
| GET | `/v1/w/:token` | What the link allows, and the sleeper's status if shared |
| POST | `/v1/w/:token/wake` | `{ kind: "ring_now" \| "schedule", fireAt?, name, message?, pin? }` |
| GET | `/v1/w/:token/events/:eventId` | Did it ring? Snoozed? Dismissed? |
| POST | `/v1/w/:token/events/:eventId/cancel` | Cancel a scheduled wake you made |

The sleeper's own rules (time window, per-day limit, cooldown, PIN, expiry) are checked on
the server on every call. Limits are per link and per address.

### Live connection
`GET /v1/ws?token=<session token>` (WebSocket). The server pushes `alarm`, `ring`,
`ring.cancel`, `wake.notice` and `me`; the device answers with `status` for each ring.
