# Network Deck

A card for every person in your property business: who they are, what you have done together, what was said, and when to speak next. It runs in the browser or as an Android app, and works without internet. Everything stays on the device unless you connect it to a server of your own, which keeps your devices in sync and lets you ask Claude.

## Start

Needs Node 24 or later, pnpm and Python 3.

```bash
pnpm install
pnpm build
pnpm start      # then open http://127.0.0.1:4321
```

Install it from the browser's address bar to get an app icon. After the first visit it also opens with the server switched off.

**Always use the same address.** Browsers tie stored data to the address, so `localhost:4321` or another port shows an empty deck. The data is still at the original address.

### On a phone

A phone needs an `https` address for installing, offline use and the microphone. [Your own server](#your-own-server) gives you one. Without a server, use the Android app, or put the `out/` folder on any static host. That folder holds only the app, never your contacts.

Each device has its own deck. Connect them to your server to keep them the same, or move them with a backup file.

## Android app

`pnpm android` makes `android/build/network-deck.apk`. Copy it to the phone and open it to install. It needs Android 10 or later. To build it, install JDK 21 and the Android SDK packages `platforms;android-36` and `build-tools;36.0.0`. The script looks in `~/.local/share/jdk-21` and `~/Android/Sdk`, or in `JAVA_HOME` and `ANDROID_HOME`.

In the app, open Settings, then **This phone**:

1. **Allow contacts and calls.** Contacts go to Sort. Calls go on the cards of people in the deck. If Android refuses because the app did not come from the Play Store, open the phone's Settings, Apps, Network Deck, and choose "Allow restricted settings" from the menu.
2. **Turn on automatic call recording in the phone's own dialer.** Android does not let other apps record calls, so Network Deck cannot do it.
3. **Choose the recordings folder.** Each recording is matched to its call by number and time. If the dialer has no folder that other apps can open, recordings cannot be collected.

Good to know:

- The app checks when it is opened and every minute while it is on screen, not in the background.
- Recordings are copied only for people sorted as business, and only from the last 30 days. People marked not relevant get no calls and no recordings.
- Recent numbers that are not in the deck are listed, with a button to add them.
- Tell people when you record them. Indian privacy law can require consent for business recordings.
- Keep `~/.config/network-deck` safe. It holds the key that signs the app, and without it an update cannot be installed over the old one.

## Your own server

One server for one person. It keeps your devices the same, holds your Claude key, and has a dashboard to manage both. It also serves the app, so you can open your deck from any browser. The Android app works with any server, so it never has to be rebuilt for yours.

### Set it up on a machine with Docker

With a domain that points to the machine, and ports 80 and 443 open to it:

```bash
./setup.sh deck.example.com
docker compose up -d --build      # then open https://deck.example.com/dashboard
```

Without a domain, for example on a computer at home with [Tailscale](https://tailscale.com/kb/1312/serve) on it and on your phone:

```bash
./setup.sh
docker compose up -d --build
tailscale serve --bg 8080         # shows the address; add /dashboard
```

`setup.sh` writes `.env` with two random passwords. `OWNER_PASSWORD` opens the dashboard. Keep a copy of the file somewhere safe and never share it. If port 8080 is taken, add `PORT=8090` to `.env`.

To update, get the new code and run `docker compose up -d --build` again. Your data stays. **`docker compose down -v` erases it.** To keep a copy of the people on the server: `docker compose exec db pg_dump -U deck deck > deck.sql`.

### Or on Vercel

```bash
pnpm install && (cd server && pnpm install --ignore-workspace)
cd server && vercel link                                  # make a new project
vercel integration add neon                               # sets DATABASE_URL
vercel blob create-store network-deck --access private    # connect it to the project
vercel env add OWNER_PASSWORD production                  # a random text of 16 or more characters
cd .. && pnpm server                                      # builds and publishes; then open /dashboard at the address it shows
```

### Connect your devices and Claude

Sign in at `/dashboard`. It shows what is still missing.

1. **Add a device.** Point the phone's camera at the picture and open the link, or enter the server's address and the code in Settings, Your server. Each code works once, for 10 minutes. For the computer you are on, choose **Use the deck in this browser**.
2. **Add your Claude key**, if you want the assistant. Get one from the [Claude Console](https://platform.claude.com/keys/api-keys). The server checks it for free before saving it.

### Safety

- Every device gets its own secret. If you lose a phone, open the dashboard and remove it: it can no longer sync or ask Claude. What is already on the phone stays there, so use a screen lock.
- A connected device can read, change and delete the whole deck. Connect only your own.
- The Claude key never leaves the server. It is stored locked with the owner password. After changing that password, enter the key again. Each device can ask Claude at most 200 times an hour. Set a spending limit in the Claude Console as well.
- The server can read the deck it stores, people marked not relevant included. It is not end-to-end encrypted, so host it only where you trust the machine.
- Once connected, the app's pages can send data only to your server. Dictation is separate: see [Voice](#voice).
- After 10 wrong passwords or codes, an address has to wait 15 minutes.

### How sync behaves

- Changes made on two devices are joined. When both changed the same detail, the later one wins. When both wrote under About, both texts are kept. An edit beats a delete.
- If you put the server's database back to an older copy, the devices send again what is missing. Someone deleted since that copy was made can come back.
- On Vercel without a Blob store, people sync but recordings stay on the device that has them. Settings says so.
- Sync is not a backup, because deletions sync as well, and the server keeps no earlier versions. Save backups from Settings.

## Use it daily

| Screen | What it is for |
| --- | --- |
| Today | Who to follow up with now, this week, and who has gone quiet for 30 days |
| People | Search and filter everyone. Select several to change, connect, merge or delete them together. On a phone, hold a person and drag to select more |
| Sort | Say who each imported contact is. Swipe right for the next card, left if not relevant, tap to open |
| Network | A map. Closer to the centre means you spoke more recently. Lines show who knows whom |
| Ask | Tell Claude what happened and it fills in the cards |
| Settings | Your server, bring in contacts, back up, export for a CRM, language, light or dark |

### Not relevant

**Not relevant** takes a person out of the lists, the map, the CRM export and what Claude can see. They stay in a "Not relevant" list under People, where you can bring them back or delete them for good. Prefer it to Delete for contacts that are also in your phone book: importing a phone book file again adds deleted people back.

### Voice

- **Dictate** turns speech into text. Pick the language in Settings.
- **Record voice note** keeps the sound with the conversation. On a computer it writes the words down as well. Phones give the microphone to one listener at a time, so there it only records.
- Dictation is done by the browser, which may send the sound to its maker, such as Google or Apple. Recordings stay on your devices, on your server if you have one, and in backups.

### Claude

Ask needs [your own server](#your-own-server) with a Claude key. Usage is billed to the account the key belongs to.

- Claude can look people up, add people, note conversations, set follow-ups, record work and connect people. Every change waits for your approval and can be undone. It cannot delete.
- The device sends the question and the cards it needs to your server, which passes them to Anthropic. People marked not relevant are never sent. The model in use, `claude-opus-5-6`, requires Anthropic to keep requests for 30 days.
- Your server does not store chats. They end when the page is closed.

## Backups

Without a server the browser holds the only copy, and clearing site data erases it. Settings saves one `.json` file with everything in it, voice notes included. The file is not encrypted. The app reminds you when the last one is more than 7 days old.

Restoring merges with what is already there. Four things to know:

- One file holds up to 350 MB of recordings. Beyond that the oldest are left out, and the app says how many.
- A person who is on two cards keeps both: what the cards say differently goes under About.
- A person deleted here comes back if an older backup still has them.
- Two people whose only number is the same shared number can be merged into one.

## Moving into a CRM

Settings exports people who have been sorted and are not marked not relevant. Recordings are not included.

- **`.csv`**: contacts only.
- **`.json`**: the whole network.

```jsonc
{
  "format": "network-deck/graph", "version": 1, "exportedAt": "…",
  "nodes": [{ "id": "…", "name": "…", "phones": ["+91…"], "email": null, "company": null, "trade": null, "area": null, "about": null,
              "roles": ["buyer"], "sides": ["demand"], "verticals": ["residential"],
              "lastContactOn": "2026-12-20", "followUp": { "date": "2026-12-28", "note": "…" }, "createdAt": "…", "updatedAt": "…" }],
  "edges": [{ "from": "id", "to": "id", "relation": "introduced" }],
  "activities": [{ "id": "…", "contactId": "…", "date": "…", "channel": "call", "text": "…" }],
  "work": [{ "id": "…", "contactId": "…", "vertical": "rental", "title": "…", "year": "2024" }]
}
```

- `introduced` points from the person who made the introduction to the person introduced. `works_with` and `family` have no direction.
- Match people on phone number first, since `phones` are in international form. `id` stays the same across exports, so importing again can update instead of adding.
- Values for `roles`, `sides`, `verticals`, `channel` and `relation` are listed at the top of `src/lib/deck.ts`.

## For developers

`pnpm dev` runs on port 4322 with its own separate data. It starts with made-up people from `src/dev/sample.ts`, once. To get them back, clear the site data for that address. `pnpm test` and `pnpm typecheck` check the code. The server has its own tests: run `node scripts/server.mjs` once after a build, then in `server/` run `DATABASE_URL=… node --test` against an empty, throwaway Postgres. `node server/serve.js` runs the server without Docker, given `DATABASE_URL`, `OWNER_PASSWORD` and `DATA_DIR`.

| File | Holds |
| --- | --- |
| `src/lib/deck.ts` | The contact model, dates, search, today's list, map layout |
| `src/lib/files.ts` | Reading and writing `.vcf`, `.csv`, backups and the CRM export |
| `src/lib/store.ts` | Saving to the browser's database |
| `src/lib/voice.ts` | Dictation and recording |
| `src/lib/assistant-tools.ts` | What Claude is told and may do |
| `src/lib/assistant.ts` | The conversation with Claude, through the server |
| `src/lib/calls.ts` | Matching calls and recordings to people |
| `src/lib/phone.ts` | Talking to the Android app |
| `src/lib/server.ts` | The server's address, pairing and this device's token |
| `src/lib/merge.ts`, `src/lib/sync.ts` | Joining edits from two devices, and sending them |
| `src/components/Dashboard.tsx` | The owner's page on the server |
| `android/`, `scripts/android.mjs` | The Android app and its build |
| `server/api/` | What the server answers: pairing, sync, recordings, Claude, dashboard |
| `server/lib/auth.js`, `server/lib/claude.js` | Passwords, tokens and the locked key; the only place that calls Claude |
| `server/serve.js`, `compose.yaml` | Hosting it yourself. Vercel uses `server/vercel.json` instead |
| `scripts/server.mjs` | Puts the built app and Claude's instructions into `server/` |
| `scripts/offline.mjs` | Makes the offline copy after a build |
