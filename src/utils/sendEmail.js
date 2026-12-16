import nodemailer from 'nodemailer';

let transporter;

function getTransporter() {
  if (transporter !== undefined) return transporter;
  if (!process.env.SMTP_HOST) {
    transporter = null; // no SMTP configured: emails are printed to the console instead
    return transporter;
  }
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

// Sending email must never break the request, so errors are logged, not thrown.
// `html` is optional; `text` is always sent too, for mail apps that show plain text only.
async function sendEmail({ to, subject, text, html }) {
  const t = getTransporter();
  if (!t) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`\n[email] To: ${to}\n[email] Subject: ${subject}\n[email] ${text}\n`);
    }
    return;
  }
  try {
    await t.sendMail({ from: process.env.EMAIL_FROM || process.env.SMTP_USER, to, subject, text, html });
  } catch (err) {
    console.error(`[email] Failed to send to ${to}: ${err.message}`);
  }
}

export default sendEmail;
