# Seenless

Seenless is a Chrome extension that lets you read X (Twitter) and LinkedIn messages without sending a Seen receipt. This repo also has a small site with a live demo of that behavior.

Turn it on, open the chat, read, leave. The receipt is not stored up and sent later.

**Keep Seenless on.** That is the only setting that reliably keeps chats unseen.

If you flip the popup switch off, encrypted X Chats you read while it was on stay held. Seen goes out for a held chat only when you read a newer message there with the switch off, open it on the phone app, or click **Let held chats send Seen** in the popup. Everything else sends Seen as normal while the switch is off.

## Try the demo

Open the site and use the two-phone demo. That page shows the behavior. The extension is what runs on x.com and linkedin.com.

## Install the extension

1. Download [seenless.zip](seenless.zip) from the site, or use the `extension` folder in this repo.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click **Load unpacked** and select the unzipped folder (or `extension`).
4. Reload open X and LinkedIn tabs.

The toolbar badge says **ON** while receipts are blocked. The popup has the switch and a count of blocked receipts.

Edge, Brave, and Arc can load the same unpacked folder.

## What gets blocked

Seenless only stops read-receipt calls:

- X `…/dm/conversation/…/mark_read.json`
- X `…/update_last_seen_event_id.json`
- X GraphQL mutations whose name is a chat read or seen receipt
- Encrypted X Chat Seen events sent through `SendMessageEventMutation` (this also stops pin and mark-unread from saving while Seenless is on)
- LinkedIn seen-receipt URLs, and messaging updates whose body sets `"read": true` without message text

Message sends are not blocked. GET requests are not blocked, so the conversation can still load.

The check lives in `extension/match.js`. `extension/inject.js` applies it to `fetch`, `XMLHttpRequest`, and `sendBeacon` inside the page. `extension/rules.json` is a network backstop for the known X and LinkedIn URLs.

## Limits

- Instagram, Messenger, and WhatsApp Web are not covered. They send receipts over a socket.
- The phone apps, other browsers, and other computers are not covered.
- Disabling or removing the extension in `chrome://extensions` stops all blocking, including held chats. Use the popup switch instead.
- Held chats are X Chat only. Classic X DMs and LinkedIn send Seen as soon as you read with the switch off.
- If a site renames the request, the popup counter will not move. Click **Copy log** in the popup to see what the page sent.

## Project layout

```
extension/     Chrome extension. Load this folder unpacked.
index.html     Landing page and demo
seenless.zip   The extension, zipped for download
test/          Matcher checks. Run with Node: node test/match.test.js
```

## Develop

```bash
node scripts/make-icons.js
node test/match.test.js
cd extension && zip -r ../seenless.zip . -x '*.DS_Store'
```
