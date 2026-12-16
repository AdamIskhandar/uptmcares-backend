// Checks your email (SMTP) settings and sends one test email, printing Gmail's real answer.
// Run from the backend folder:  node check-email.js someone@student.uptm.edu.my
import './src/config/env.js';
import nodemailer from 'nodemailer';

const to = process.argv[2];
const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM } = process.env;
const hide = (s = '') => (s.length > 4 ? `${s.slice(0, 2)}${'*'.repeat(s.length - 4)}${s.slice(-2)} (${s.length} characters)` : '(missing)');

console.log(`SMTP_HOST  : ${SMTP_HOST || '(missing)'}`);
console.log(`SMTP_PORT  : ${SMTP_PORT || '(missing, 587 is used)'}`);
console.log(`SMTP_USER  : ${SMTP_USER || '(missing)'}`);
console.log(`SMTP_PASS  : ${hide(SMTP_PASS)}`);
console.log(`EMAIL_FROM : ${EMAIL_FROM || '(missing, SMTP_USER is used)'}\n`);

if (!SMTP_HOST) {
  console.log('SMTP_HOST is empty, so the backend only PRINTS emails in this window and sends nothing.');
  console.log('Set SMTP_HOST=smtp.gmail.com and the other SMTP_ lines in .env.');
  process.exit(1);
}
if (/\s/.test(SMTP_PASS || '')) console.log('Warning: SMTP_PASS contains spaces. Remove them (write the 16 letters together).\n');
if (/^["']|["']$/.test(SMTP_PASS || '')) console.log('Warning: SMTP_PASS starts or ends with a quote. Remove the quotes.\n');
if (!to) {
  console.log('Add the address to send a test to, e.g.:  node check-email.js kl2508019764@student.uptm.edu.my');
  process.exit(1);
}

const t = nodemailer.createTransport({
  host: SMTP_HOST,
  port: Number(SMTP_PORT) || 587,
  secure: Number(SMTP_PORT) === 465,
  auth: { user: SMTP_USER, pass: SMTP_PASS },
});

try {
  await t.verify();
  console.log('1) Sign-in to the mail server: OK\n');
} catch (err) {
  console.log(`1) Sign-in to the mail server FAILED: ${err.message}\n`);
  if (/535|BadCredentials|Invalid login/i.test(err.message)) {
    console.log('Gmail does not accept SMTP_USER + SMTP_PASS. Make a new App Password at');
    console.log('https://myaccount.google.com/apppasswords while signed in as SMTP_USER, put it in SMTP_PASS, and run this again.');
  }
  process.exit(1);
}

try {
  const info = await t.sendMail({
    from: EMAIL_FROM || SMTP_USER,
    to,
    subject: 'UPTMCares test email',
    text: `This is a test from UPTMCares, sent ${new Date().toLocaleString('en-MY')}. If you can read it, email works.`,
  });
  console.log('2) Test email handed to Gmail:');
  console.log(`   accepted: ${info.accepted.join(', ') || '(none)'}`);
  console.log(`   rejected: ${info.rejected.join(', ') || '(none)'}`);
  console.log(`   answer  : ${info.response}\n`);
  console.log(`Gmail accepted it. If it is not in ${to}'s inbox in a few minutes, check Spam/Junk,`);
  console.log(`and check the "Sent" folder of ${SMTP_USER} for a bounce message.`);
} catch (err) {
  console.log(`2) Sending FAILED: ${err.message}`);
  process.exit(1);
}
