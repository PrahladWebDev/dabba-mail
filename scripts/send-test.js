// Sends test mails to your local server, without needing DNS.   npm run send -- rahul
import nodemailer from 'nodemailer';
const name = process.argv[2] || 'rahul', port = Number(process.env.SMTP_PORT || 2525), domain = process.env.MAIL_DOMAINS?.split(',')[0] || 'tempmail.prahladsingh.in';
const t = nodemailer.createTransport({ host: '127.0.0.1', port, secure: false, tls: { rejectUnauthorized: false } });
const code = String(Math.floor(100000 + Math.random() * 900000));
await t.sendMail({ from: '"Chai Point" <hello@example.com>', to: `${name}@${domain}`, subject: 'Confirm your email address',
  text: `Namaste!\n\nYour verification code is ${code}. It works for 10 minutes.\n\nOr open this link:\nhttps://example.com/verify?token=abc123\n\nIf you did not sign up, ignore this mail.`,
  html: `<div style="font-family:sans-serif;max-width:480px;padding:24px;border:1px solid #ddd"><h2 style="color:#17594a">Namaste!</h2><p>Your verification code is</p><p style="font-size:32px;font-weight:bold;letter-spacing:4px">${code}</p><p><a href="https://example.com/verify?token=abc123" style="background-color:#17594a;color:#fff;padding:12px 20px">Confirm email</a></p><img src="https://example.com/track.gif" alt="logo"><script>alert(1)</script></div>`,
  attachments: [{ filename: 'welcome.pdf', content: 'demo' }] });
console.log(`Sent to ${name}@${domain} with code ${code}`);
