# Dabba Mail

Throwaway inboxes for testing sign-up emails and OTPs. It receives real mail, shows it live, finds the code for you and deletes everything after 24 hours.

## Run it on your computer

Needs Node 20.19 or newer. Redis is not needed for this.

```bash
npm install
npm start                  # open http://localhost:4220
npm run send -- rahul      # in a second terminal: sends a test mail to the "rahul" inbox
npm test
```

Open `http://localhost:4220/i/rahul` to see it arrive. Real mail from the internet only works on the server.

## How it works

```
website sends mail -> port 25 (lib/smtp.js) -> cleaned (lib/parse.js) -> Redis, 24 h (lib/store.js) -> Socket.io -> browser
                                                                                                  \-> /api for tests
```

## Put it online

Follow `DEPLOYMENT_GUIDE.md`.

## Owner tools

Run these on the server, in the project folder. There is no admin page.

```bash
npm run admin -- stats
npm run admin -- read abuse
npm run admin -- block inbox badname
npm run admin -- block from spam-domain.com
```

## What is protected

- It only accepts mail for `MAIL_DOMAINS` and has no code to send or forward, so it can't be used for spam.
- `admin`, `webmaster`, `hostmaster` and similar names are closed. Certificate companies use them to check who owns a domain.
- `abuse` and `postmaster` accept mail, but only you can read them.
- Mail HTML is cleaned, then shown in a sandboxed frame with scripts, forms, images and outside files blocked. It can't be opened as a page of its own.
- Limits: mail size, mails per inbox, connections, requests, and total storage, so a flood can't fill the Redis your other projects share.

**What it cannot do:** hide that the domain is disposable, stop a large DDoS, or keep an inbox private.

Font: Anek Latin by Ek Type, SIL Open Font License (`public/fonts`).

## Phone app

The Android/iOS app (Expo) lives in [`mobile/`](mobile/). It uses the same `/api` as the website. See [`mobile/README.md`](mobile/README.md) to run and build it.
