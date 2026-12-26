# How Whisdeck is built

Whisdeck keeps the people you know, and Whis, its butler, keeps the deck. You talk; Whis asks, proposes and files. You approve every change with one tap.

## The parts

```
 phone / browser                          your own server (optional)              others
┌──────────────────────────┐  sync       ┌──────────────────────────┐
│ the deck (IndexedDB)     │◄───────────►│ Postgres + recordings    │
│ Whis: chat, tools, rules │  chat       │ Claude key, instructions │──► Claude API
│ graph, filters, exports  │────────────►│ dashboard                │
└──────────────────────────┘             │ /api/mcp, /api/graph     │◄── CRM, AI agents (read only)
                                         └──────────────────────────┘
```

- **The device owns the deck.** Everything works offline. The server is a meeting point, never a requirement.
- **Whis's tools run on the device,** on the deck that is there. The server only passes the conversation to Claude, with instructions and tools that a device cannot change.
- **One owner per server.** There are no accounts.

## The setup

Whisdeck has no fixed line of business. A *setup* says what the deck is for, and Whis fills it in by asking (`src/lib/setup.ts`):

| Field | Meaning |
| --- | --- |
| `field`, `about` | What the owner does and wants from their network, in their words |
| `groups` | 2 to 4 kinds of people. Each has its own shape and colour, by position |
| `roles` | Up to 4 per group. A person can have several |
| `kinds` | Up to 10 kinds of work, optional |
| `quietAfter` | Days without contact before someone counts as quiet |
| `region` | The country of phone numbers written without a country code |

The setup syncs as one row called `@setup`. The later edit wins, except that a device meeting a server for the first time takes the server's. Cards keep role ids that the setup no longer lists, so a changed setup never destroys what is on a card.

## The graph

People are nodes and `links` are edges, stored once on one of the two people. `src/lib/graph.ts` answers questions about it, with no model involved:

- **strength**: 0 to 100, from how recently and how often you spoke
- **route**: the shortest chain of introductions to someone
- **around**: everyone within a few steps of a person
- **overview**: connectors, separate circles, and people connected to nobody

## Guardrails

Each rule is enforced in code, not only asked for in the instructions.

| Rule | Where |
| --- | --- |
| Nothing is saved until the owner approves it, and it can be undone | `src/lib/assistant.ts` |
| Whis cannot delete anyone | There is no tool for it |
| People marked not relevant are never sent to Claude or to other systems | `visible`, `forCrm`, `holdsSetAside` |
| Every tool input is checked before it is used | `wrongWith` |
| A setup cannot drop a role that people still have | `problemWith` |
| At most 50 people change in one step, and 16 steps answer one question | `src/lib/assistant-tools.ts`, `src/lib/assistant.ts` |
| A device can ask at most 200 times an hour | `server/api/chat.js` |
| A recording is written down only when someone asks, at most 60 times an hour for a device, and never for people marked not relevant | `server/api/transcribe.js`, `Transcript` in `src/components/Card.tsx` |
| Other systems can only read, with a token of their own that can be taken back | `server/lib/agents.js` |

## Updates

A version tag builds everything at once (`.github/workflows/release.yml`):

- **Phone**: the app reads `update.json` from the latest release, checks the file's SHA-256, and hands it to Android, which refuses anything not signed with the same key.
- **Server and dashboard**: one image. The `updates` service in `compose.yaml` fetches it every hour.
- **Browser**: the service worker takes the new version the next time the deck opens.

## Names that stay

`app.networkdeck`, the `networkdeck://` link, the `network-deck` database and the `deck:` preferences come from the project's first name. Changing them would cut existing installs off from their data and updates.
