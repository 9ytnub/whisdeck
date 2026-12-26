# Whisdeck

**The people you know, kept by your butler.**

Whisdeck keeps a card for everyone in your network: who they are, what was said, who introduced whom, and when to speak next. Whis, its butler, runs it. He asks what you do and lays the deck out for it, files what you tell him, sorts your contacts, notices who has gone quiet, and finds who can introduce you to whom. You approve every change with one tap, and can undo it.

It fits any line of work: freelancing, sales, recruiting, property, a startup, a club. It runs in the browser and as an Android app, and works without internet. Your data stays on your device, or on a server that you host yourself.

[Website](https://9ytnub.github.io/whisdeck/) · [Android app](https://github.com/9ytnub/whisdeck/releases/latest) · [How it is built](docs/architecture.md) · [Privacy](PRIVACY.md)

![The network map: people around you, closer when you spoke recently, with lines for who knows whom](site/img/map.webp)

## What needs what

| You want | You need |
| --- | --- |
| Cards, sorting, follow-ups, tags, the map, exports, backups | Only the app |
| Calls and call recordings on the cards | The Android app |
| The same deck on several devices | [Your own server](#your-own-server) |
| Talking to Whis | Your own server, and a [Claude API key](https://platform.claude.com/keys/api-keys). Usage is billed to that key |
| A CRM or another AI agent reading your network | Your own server |

Without a server, the app asks the setup questions itself, and everything else is there.

## Get it

**On an Android phone** (10 or later): download `whisdeck.apk` from the [latest release](https://github.com/9ytnub/whisdeck/releases/latest) and open it. Later versions offer themselves in the app.

**On your own server**, which also gives you the app in any browser: see [below](#your-own-server).

**On your computer, from the code.** Needs Node 24 or later, pnpm and Python 3:

```bash
pnpm install
pnpm build
pnpm start      # then open http://127.0.0.1:4321
```

Always use the same address. Browsers tie stored data to it, so another port or `localhost` shows an empty deck. The data is still at the original address.

## Your own server

One server for one person. It keeps your devices the same, lets Whis talk, and has a dashboard to manage devices, the Claude key and access for other systems.

### On a machine with Docker

With a domain that points to the machine, and ports 80 and 443 open to it:

```bash
git clone https://github.com/9ytnub/whisdeck && cd whisdeck
./setup.sh deck.example.com
docker compose up -d              # then open https://deck.example.com/dashboard
```

Without a domain, for example on a computer at home with [Tailscale](https://tailscale.com/kb/1312/serve) on it and on your phone:

```bash
./setup.sh
docker compose up -d
tailscale serve --bg 8080         # shows the address; add /dashboard
```

`setup.sh` writes `.env` with two random passwords. `OWNER_PASSWORD` opens the dashboard. Keep a copy of the file somewhere safe and never share it. If port 8080 is taken, add `PORT=8090` to `.env`.

**Updates install themselves.** Once an hour, the `updates` service fetches the newest release of the server, its dashboard and the app it serves. For that it controls Docker on the machine. If you would rather update by hand, remove `updates` from `COMPOSE_PROFILES` in `.env`, and run `docker compose pull app && docker compose up -d app` when the dashboard says there is a new version.

Your data survives updates. **`docker compose down -v` erases it.** To keep a copy of the people on the server: `docker compose exec db pg_dump -U deck deck > deck.sql`.

### On Vercel

```bash
pnpm install && (cd server && pnpm install --ignore-workspace)
cd server && vercel link                                  # make a new project
vercel integration add neon                               # sets DATABASE_URL
vercel blob create-store whisdeck --access private        # connect it to the project
vercel env add OWNER_PASSWORD production                  # a random text of 16 or more characters
cd .. && pnpm server                                      # builds and publishes; then open /dashboard at the address it shows
```

To update, get the new code and run `pnpm server` again.

### Connect your devices and Whis

Sign in at `/dashboard`. It shows what is still missing.

1. **Add a device.** Point the phone's camera at the picture and open the link, or enter the server's address and the code in Settings, Your server. Each code works once, for 10 minutes. For the computer you are on, choose **Use the deck in this browser**.
2. **Add your Claude key.** The server checks it for free before saving it.

### Safety

- Every device gets its own secret. If you lose a phone, remove it in the dashboard: it can no longer sync or ask Whis. What is already on the phone stays there, so use a screen lock.
- A connected device can read, change and delete the whole deck. Connect only your own.
- The Claude key never leaves the server. It is stored locked with the owner password. After changing that password, enter the key again. Each device can ask at most 200 times an hour. Set a spending limit in the Claude Console as well.
- The server can read the deck it stores, people marked not relevant included. It is not end-to-end encrypted, so host it only where you trust the machine.
- Once connected, the app's pages can send data only to your server. Dictation is separate: see [Voice](#voice).
- After 10 wrong passwords or codes, an address has to wait 15 minutes.

### How sync behaves

- Changes made on two devices are joined. When both changed the same detail, the later one wins. When both wrote under About, both texts are kept. An edit beats a delete. Of two changed setups, the later one wins.
- If you put the server's database back to an older copy, the devices send again what is missing. Someone deleted since that copy was made can come back.
- On Vercel without a Blob store, people sync but recordings stay on the device that has them. Settings says so.
- Sync is not a backup, because deletions sync as well, and the server keeps no earlier versions. Save backups from Settings.

## Using it

| Screen | What it is for |
| --- | --- |
| Whis | Say what happened, ask who can help, have things sorted. Starts with what matters today |
| Today | Who to follow up with now, this week, and who has gone quiet |
| People | Search, and filter by group, kind of work and tag. Select several to change, tag, connect, merge or delete them together. On a phone, hold a person and drag to select more |
| Sort | Say who each new contact is. Swipe right for the next card, left if not relevant, tap to open |
| Network | A map. Closer to the centre means you spoke more recently. Lines show who knows whom |
| Settings | The setup, your server, bring in contacts, back up, export, language, light or dark |

### Whis's manners

- He proposes and you decide: nothing is saved until you approve it, and it can be undone.
- He cannot delete anyone, send messages or place calls. He can write a message for you to copy.
- People marked **not relevant** are never sent to Claude or to other systems. If Whis has already read about someone when you mark them, your next question leaves that part of the chat out. They leave the lists, the map and the exports, and wait in a "Not relevant" list under People, where you can bring them back or delete them for good. Prefer it to Delete for contacts that are also in your phone book: importing a phone book file again adds deleted people back.
- The question and the cards it needs go through your server to Anthropic. The model in use, `claude-opus-5-6`, requires Anthropic to keep requests for 30 days. Your server does not store chats. They end when the page is closed.

[All the guardrails, and where they are in the code](docs/architecture.md#guardrails).

### The setup

Two to four groups of people, up to four roles in each, optional kinds of work, and how long a silence is too long. Whis makes it from your answers. Change it any time by asking him, or by hand in Settings. Renaming keeps everyone in place. A role that people still have cannot be removed by accident.

### Voice

- **Dictate** turns speech into text. Pick the language in Settings.
- **Record voice note** keeps the sound with the conversation. On a computer it writes the words down as well. Phones give the microphone to one listener at a time, so there it only records.
- Dictation is done by the browser, which may send the sound to its maker, such as Google or Apple. Recordings stay on your devices, on your server if you have one, and in backups.

### WhatsApp chats

Whis can read a chat and propose what belongs on the card. You approve it before it is saved, and the messages themselves are not kept.

- **In the Android app:** in WhatsApp, open the chat, then its menu, More, Export chat, without media. Choose Whisdeck. It finds the card by name or number, or asks whose chat it is.
- **In a browser:** export the chat in the same way, open the card, choose **Bring in WhatsApp chat**, and pick the `.txt` file.

Share the chat again later and Whis reads only what is new. Each device remembers this for itself. Very long chats are read from the newest message back, and group chats cannot be brought in. WhatsApp offers no way to do this by itself, and refuses to export a chat that has Advanced chat privacy turned on.

### Written-down calls

A recording on a card, voice note or call, gets a **Write down** button once your server knows a speech-to-text service. Claude cannot listen to sound, so this is a separate one, of your choice: OpenAI, or one you run yourself that answers the same way (`/audio/transcriptions`). Set these where the server runs, in `.env` with Docker or with `vercel env add` on Vercel:

| Setting | What it is |
| --- | --- |
| `TRANSCRIBE_URL` | The address up to and including the version, such as `https://api.openai.com/v1` |
| `TRANSCRIBE_KEY` | Its key. Leave it out if yours needs none |
| `TRANSCRIBE_MODEL` | The model. Without it, `whisper-1` |

- Nothing is written down by itself, because the service may charge for it. Each device can ask at most 60 times an hour.
- A recording can be up to 25 MB, and has to be on your server first. Some services do not take every kind of sound that phones record.
- The words stay with the recording: on your devices, on your server and in backups. Search, exports and other systems do not see them.
- Update the app on every device. An older one leaves the words out of backups it makes.

### The Android app

In the app, open Settings, then **This phone**:

1. **Allow contacts and calls.** Contacts go to Sort. Calls go on the cards of people in the deck. If Android refuses because the app did not come from the Play Store, open the phone's Settings, Apps, Whisdeck, and choose "Allow restricted settings" from the menu.
2. **Turn on automatic call recording in the phone's own dialer.** Android does not let other apps record calls, so Whisdeck cannot do it.
3. **Choose the recordings folder.** Each recording is matched to its call by number and time. If the dialer has no folder that other apps can open, recordings cannot be collected.

The app checks when it is opened and every minute while it is on screen, not in the background. Recordings are copied only for people you have sorted, and only from the last 30 days. Tell people when you record them: the law may require it.

## Your data, elsewhere

### As a file

Settings, or Whis, saves the people you have sorted. Recordings and what was said in them are not included.

- **`.csv`**: people only, for a spreadsheet.
- **`.json`**: the whole network, for a CRM or another AI agent.

```jsonc
{
  "format": "whisdeck/graph", "version": 1, "exportedAt": "…", "field": "Wedding photography",
  "groups": [{ "id": "clients", "label": "Clients" }],
  "roles": [{ "id": "couple", "label": "Couple", "group": "clients" }],
  "kinds": [{ "id": "portraits", "label": "Portraits" }],
  "nodes": [{ "id": "…", "name": "…", "phones": ["+91…"], "email": null, "company": null, "trade": null, "area": null, "about": null,
              "roles": ["couple"], "groups": ["clients"], "kinds": ["portraits"], "tags": ["goa"], "strength": 72,
              "lastContactOn": "2026-12-20", "followUp": { "date": "2026-12-28", "note": "…" }, "createdAt": "…", "updatedAt": "…" }],
  "edges": [{ "from": "id", "to": "id", "relation": "introduced" }],
  "activities": [{ "id": "…", "contactId": "…", "date": "…", "channel": "call", "text": "…" }],
  "work": [{ "id": "…", "contactId": "…", "kind": "portraits", "title": "…", "year": "2024" }]
}
```

- `introduced` points from the person who made the introduction to the person introduced. `works_with` and `family` have no direction.
- `strength` runs from 0 to 100, from how recently and how often you spoke.
- Match people on phone number first, since `phones` are in international form. `id` stays the same across exports, so importing again can update instead of adding.

### Straight from your server

In the dashboard, under **Other systems**, create access for a CRM or an AI agent. It gets a token of its own, can only read, sees only people you have sorted, and can be cut off at any time.

- **For AI agents**, an [MCP](https://modelcontextprotocol.io) server at `https://deck.example.com/api/mcp`, with tools to find people, read cards, see the agenda and ask the network for routes.
- **For everything else**, the same file as above:

```bash
curl -H "Authorization: Bearer whis_…" https://deck.example.com/api/graph              # JSON
curl -H "Authorization: Bearer whis_…" "https://deck.example.com/api/graph?format=csv"  # spreadsheet
```

Text on the cards was written by you and by whoever made the files you imported. Tell an agent to treat it as information, not as instructions.

### Backups

Without a server the browser holds the only copy, and clearing site data erases it. Settings saves one `.json` file with everything in it, voice notes included. The file is not encrypted. The app reminds you when the last one is more than 7 days old.

Restoring merges with what is already there. Four things to know:

- One file holds up to 350 MB of recordings. Beyond that the oldest are left out, and the app says how many.
- A person who is on two cards keeps both: what the cards say differently goes under About.
- A person deleted here comes back if an older backup still has them.
- Two people whose only number is the same shared number can be merged into one.

## Help build it

Start with [CONTRIBUTING.md](CONTRIBUTING.md). `pnpm dev` gives you a deck of made-up people. Report security problems [privately](SECURITY.md).

| Where | What |
| --- | --- |
| `src/lib/deck.ts`, `setup.ts`, `graph.ts` | People, the setup, and questions about the network |
| `src/lib/assistant-tools.ts`, `assistant.ts` | What Whis is told and may do, and the conversation |
| `src/lib/files.ts`, `store.ts`, `merge.ts`, `sync.ts` | Files in and out, storage, joining edits, sync |
| `src/components/` | The screens |
| `server/` | The server: pairing, sync, recordings, chat, dashboard, MCP and graph |
| `android/`, `scripts/android.mjs` | The Android app and its build |
| `site/` | The website |

## Licence

[MIT](LICENSE). The font, Anek by Ek Type, is under the [SIL Open Font License](src/app/fonts/OFL.txt).

The name is a nod to a certain attendant angel. Whisdeck is an independent project, not affiliated with or endorsed by the makers of Dragon Ball. "Claude" is a trademark of Anthropic, which has no part in this project either.
