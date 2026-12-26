# Privacy

Whisdeck has no accounts and no analytics. Nobody but you runs a server for your deck.

## What leaves your device, and when

- **By default, your deck does not leave.** It stays on the device. The Android app only asks GitHub for updates, as described below.
- **To your own server,** once you connect one. Your devices sync with it, and voice notes are kept there too.
- **From your server to Anthropic,** when you talk to Whis. The server sends your question and the cards Whis needs. People marked not relevant are not sent; if Whis had already read about someone, that part of the chat is left out from your next question on. Your server does not store chats. Anthropic keeps those requests for 30 days, as it requires for the model in use.
- **A WhatsApp chat** goes to Anthropic in the same way when you bring it in, with the other person's messages in it. Whisdeck keeps only what you approve, not the chat.
- **From your server to a speech-to-text service,** only if you set one up, and only when you press Write down on a recording. The whole recording is sent, so the other person's voice is too. What the service keeps is up to its own terms. If you run the service yourself, the sound stays with you.
- **Dictation** is done by your browser or phone. It may send the sound to its maker, such as Google or Apple.
- **Updates.** The Android app and the server ask GitHub whether there is a new version. That shows GitHub your internet address.
- **Other systems** that you give a token to can read the people you have sorted. They never see people marked not relevant.

## Erase everything

- On a phone, delete the app. In a browser, clear the site data for the address you use.
- On your own server, `docker compose down -v` erases its data.

Erasing one device does not erase the others or your server.

## Other people's details

The deck holds details about other people. Local privacy law may apply to you as the owner, including the law on recording calls. Tell people when you record them.
