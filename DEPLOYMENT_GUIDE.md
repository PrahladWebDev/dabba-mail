# Dabba Mail — Complete Deployment Guide
### Site: tempmail.prahladsingh.in · Addresses: anything@tempmail.prahladsingh.in

Worth reading Part 0 before starting:

- **One app does two jobs.** It serves the website on port `4220` (behind Nginx) and receives mail on port `25` (directly, not through Nginx).
- **No Postfix or other mail server is needed.** You already checked that port 25 is unused. Don't install one, or it will take the port.
- **Redis is required in production.** It reuses the Redis you already run, under keys that start with `dabba:`, and never uses more than about 100 MB for mail.
- **It only receives.** It can't send mail, so it can't get your server listed for spam.
- **Run exactly one PM2 process.** Only one program can own port 25.

Check that the website port is free. This must print nothing:

```bash
sudo lsof -i :4220
```

---

# PART 1 — Test that port 25 is open from outside

**Do this first.** An unused port can still be blocked by a firewall or by your hosting company. If it is blocked, nothing else here will work.

```bash
ssh prahlad@50.6.44.245
sudo ufw status
```

Only if that says `Status: active`:

```bash
sudo ufw allow 25/tcp
```

Now open port 25 for 5 minutes with an empty folder:

```bash
mkdir -p /tmp/port25 && cd /tmp/port25
sudo timeout 300 python3 -m http.server 25
```

While it runs, open an online port checker, such as `https://portchecker.co`. Enter `50.6.44.245` and port `25`.

- **Open:** good. Press `Ctrl + C` and go on.
- **Closed:** ask your hosting company to "allow inbound TCP port 25 to 50.6.44.245". If they refuse, stop here: this project can't work on that server.

Don't test this from your laptop. Most home internet companies block port 25, so it would look closed even when it is open.

---

# PART 2 — Push the project to GitHub

On your **own computer**, unzip `dabba-mail.zip`. Create an empty GitHub repo called `dabba-mail`, then:

```bash
cd dabba-mail
git init -b main
git add .
git commit -m "Dabba Mail: first version"
git remote add origin https://github.com/PrahladWebDev/dabba-mail.git
git push -u origin main
```

The **test** step in Actions should be green. The **deploy** step will fail, because the VPS isn't ready yet. That's expected.

---

# PART 3 — Get the project onto the VPS

```bash
node -v
```

Must be `v20.19` or higher. If it is lower, plan the upgrade for a quiet time, because your other projects use the same Node and need a quick check afterwards.

```bash
cd /var/www/projects
git clone https://github.com/PrahladWebDev/dabba-mail.git dabba-mail
cd dabba-mail
npm ci --omit=dev
```

CHECK:

```bash
ls -a
```

Should show `server.js`, `lib`, `public`, `deploy`, `data`, `.env.example` and `node_modules`.

---

# PART 4 — DNS

At your domain registrar for `prahladsingh.in`, add two records:

| Type | Host | Value | Priority |
|---|---|---|---|
| A | tempmail | 50.6.44.245 | |
| MX | tempmail | tempmail.prahladsingh.in | 10 |

Be careful that the MX record's host is `tempmail`, **not** `@`. A record on `@` would take over the mail for your main domain.

CHECK:

```bash
dig +short A tempmail.prahladsingh.in
dig +short MX tempmail.prahladsingh.in
```

Should print `50.6.44.245`, then `10 tempmail.prahladsingh.in.`

---

# PART 5 — Let the app use port 25

Linux only lets root open ports below 1024. This setting lowers that limit to 25, so the app can run as `prahlad` instead of root:

```bash
echo 'net.ipv4.ip_unprivileged_port_start=25' | sudo tee /etc/sysctl.d/60-dabba-mail.conf
sudo sysctl --system > /dev/null
```

CHECK:

```bash
sysctl -n net.ipv4.ip_unprivileged_port_start
```

Must print `25`. It applies to every user on the server, which is fine on a VPS that only you use. It stays after a reboot.

---

# PART 6 — Encryption key and .env

Make a certificate for incoming mail. Mail servers accept a self-made one:

```bash
cd /var/www/projects/dabba-mail
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -subj "/CN=tempmail.prahladsingh.in" \
  -keyout data/smtp-key.pem -out data/smtp-cert.pem
chmod 600 data/smtp-key.pem
```

Create the settings file:

```bash
cp .env.example .env
chmod 600 .env
nano .env
```

Only one line needs you: put your Redis password after `REDIS_PASSWORD=`. Leave it empty if you never set one. It's the same value as in Clipboard Cloud's `backend/.env`. Save with `Ctrl+O`, `Enter`, `Ctrl+X`.

---

# PART 7 — Start it with PM2

```bash
cd /var/www/projects/dabba-mail
pm2 start deploy/ecosystem.config.cjs
pm2 save
```

CHECK:

```bash
pm2 logs dabba-mail --lines 10 --nostream
curl http://127.0.0.1:4220/api/health
sudo ss -ltnp | grep ':25 '
```

The log should say `Receiving mail for tempmail.prahladsingh.in on port 25`, curl should return `{"ok":true}`, and the last command should show `node`.

---

# PART 8 — Nginx and SSL

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/tempmail.prahladsingh.in
sudo ln -s /etc/nginx/sites-available/tempmail.prahladsingh.in /etc/nginx/sites-enabled/
sudo nginx -t
```

Only if that says `test is successful`:

```bash
sudo systemctl reload nginx
sudo certbot --nginx -d tempmail.prahladsingh.in
```

CHECK:

```bash
curl -I https://tempmail.prahladsingh.in
```

Should be `200`. Certbot edits the live Nginx file, so don't copy `deploy/nginx.conf` over it again later.

---

# PART 9 — The real test

1. Open `https://tempmail.prahladsingh.in` on your phone. It should show an address and a green **Live** dot.
2. Tap **Copy address**.
3. Send a mail to it from your Gmail, with the subject `Test` and the text `Your verification code is 482913`.
4. It should appear by itself, usually within a minute, with the code in yellow.
5. Open the **Original** tab and check that the mail's design shows.
6. Send a mail from Gmail to `abuse@tempmail.prahladsingh.in`, then read it on the VPS:
   ```bash
   npm run admin -- read abuse
   ```
7. Test the API:
   ```bash
   curl https://tempmail.prahladsingh.in/api/random
   ```

If the mail doesn't arrive, Gmail usually sends you an error mail that says why. Read that first.

---

# PART 10 — CI/CD

In the GitHub repo, open Settings → Secrets and variables → Actions and add the same four secrets as before:

| Secret | Value |
|---|---|
| `VPS_HOST` | `50.6.44.245` |
| `VPS_USER` | `prahlad` |
| `VPS_SSH_KEY` | private key contents (`cat ~/.ssh/prahladsingh_deploy`) |
| `VPS_PORT` | `22` |

Then open the failed first run in **Actions** and press **Re-run failed jobs**. After that, every push to `main` tests and deploys by itself.

Mail is down for a few seconds during a deploy. That's fine, because mail servers try again.

---

# PART 11 — Looking after it

Once a day for the first week, then weekly:

```bash
cd /var/www/projects/dabba-mail
npm run admin -- stats
npm run admin -- read abuse
```

Complaints are deleted after 24 hours like all other mail, so you can miss one if you don't check. To stop someone:

```bash
npm run admin -- block inbox badname
npm run admin -- block from spam-domain.com
npm run admin -- block ip 203.0.113.9
```

Blocks start within 30 seconds. Also check `https://transparencyreport.google.com/safe-browsing/search` for `prahladsingh.in` now and then. If Google ever marks it as unsafe, run `pm2 stop dabba-mail` first and find the cause after, because a warning would affect your portfolio too.

---

## If something breaks, check in this order

1. **`pm2 logs dabba-mail --lines 50`.** A line that starts with `Not starting` or `Cannot` says what is wrong.
2. **`no permission, see Part 5`:** the port setting is missing. Repeat Part 5, then `pm2 restart dabba-mail`.
3. **`cannot use Redis`:** wrong password in `.env`. `NOAUTH` means it's missing and `WRONGPASS` means it's wrong.
4. **Site works but no mail arrives:** check in this order: the MX record (Part 4), port 25 from outside (Part 1), then `sudo ss -ltnp | grep ':25 '`.
5. **Gmail works but one website's mail doesn't:** that website probably blocks throwaway addresses. You can't fix that.
6. **No green Live dot:** the `/socket.io/` part of the Nginx file is missing, or `PUBLIC_URL` in `.env` isn't exactly your address.
7. **502 Bad Gateway:** the app isn't running. Run `curl http://127.0.0.1:4220/api/health`.

## Roll back a bad deploy

On your own computer:

```bash
git revert HEAD
git push
```
