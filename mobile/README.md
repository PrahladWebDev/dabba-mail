# Dabba Mail app (Expo SDK 57, React Native 0.86)

Run every command below from this `mobile/` folder.

The phone app for Dabba Mail. It talks to the same server and the same `/api` as the website, and keeps the same look.

## Server route

The **Original** tab uses `GET /api/inbox/:name/:id/design`, which is in this repo's `lib/web.js`. After you deploy the server, it works.

## Run it

```bash
npm install
npx expo install --check      # confirms every package matches SDK 57
npx expo start                # scan the QR code with Expo Go, or press "a" for an emulator
```

It points at `https://tempmail.prahladsingh.in`. To test against a server on your computer, copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to your LAN address (not `localhost`).

## Build for the Play Store

```bash
npm i -g eas-cli
eas login
eas init                               # creates the project id
eas build -p android --profile preview      # an APK you can install and try first
eas build -p android --profile production    # the .aab file for Google Play
eas submit -p android --profile production   # uploads it to the internal testing track
```

Things to do in the Play Console:

- Application id is `in.prahladsingh.dabbamail` (in `app.json`, under `android.package`). Change it now if you want another one. It cannot change after the first upload.
- Add a **privacy policy URL**. Google requires it. The app stores only your saved inbox names and settings on the phone.
- Data safety form: the app collects no personal data. Inbox names you type are sent to your server to read mail, and mail is deleted after 24 hours.
- Store pictures are ready in `store/`: `icon-512.png` and `feature-graphic.png`. You still need phone screenshots.
- A new personal Play account must run a closed test with 12 testers for 14 days before it can publish to production. Check the current rule in the Play Console.

## What is in the app

| Website | App |
| --- | --- |
| Home with address, random name, live inbox | **Inbox** tab |
| Mail page: Text, Original, HTML, Links, Headers, sender check, OTP copy | Mail screen |
| My inboxes (up to 10, labels, Admin/User/Guest) | **My inboxes** tab |
| Light and dark theme | Settings: same as phone, light, dark |
| Sound on new mail | Vibrate on new mail |
| Docs and API playground | Settings opens them in the browser |
| Shared link `/i/name` | Opens in the app through `dabbamail://i/name` |

## Good to know

- Mail arrives live while the app is open. Push notifications while the app is closed would need a small server addition (Firebase), so they are not in this version.
- Live updates use the same Socket.io connection as the site. If it cannot connect, the app shows "Checking every 15 s" and polls instead, so mail still arrives.
- Making `https://tempmail.prahladsingh.in/i/name` links open the app directly needs an `assetlinks.json` file on the server. Not set up here.
