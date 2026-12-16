// Email alerts for the complaint workflow:
//  - a new complaint that could NOT be routed automatically is emailed to every administrator
//  - an assigned complaint (automatically, by the admin, or transferred) is emailed to the
//    department and its person in charge
//  - the student or staff member who complained is emailed at every update
//    (assigned, in progress, resolved, closed, rejected, new reply), unless they
//    turned "Email notifications" off in the app
// Emails are sent in the background, so a slow mail server never delays the API response.
import User from '../models/User.js';
import sendEmail from './sendEmail.js';
import { ROLES } from '../config/constants.js';

// CLIENT_URL may list several origins (for CORS); the first one is the web portal
const portalUrl = () => (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/$/, '');
const complaintLink = (complaint) => `${portalUrl()}/complaints/${complaint._id}`;

const escapeHtml = (v = '') =>
  String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const formatDate = (d) =>
  new Date(d).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' });

const ROLE_LABEL = { student: 'Student', staff: 'Staff' };
const STAFF_LABEL = { lecturer: 'Lecturer', admin_staff: 'Admin staff' };

function describeComplainant(u) {
  if (!u) return '-';
  const role = u.role === 'staff' && u.staffType ? STAFF_LABEL[u.staffType] : ROLE_LABEL[u.role] || u.role;
  return [u.name, role, u.idNumber, u.email].filter(Boolean).join(' · ');
}

// Unique, valid addresses only
function uniqueEmails(list) {
  const seen = new Set();
  return list
    .filter(Boolean)
    .map((e) => String(e).trim().toLowerCase())
    .filter((e) => e.includes('@') && !seen.has(e) && seen.add(e));
}

// Builds the plain-text and HTML versions of one email.
// Optional parts: `highlight` (a coloured box, e.g. a reply or rejection reason), `description`,
// `files`, a button (`buttonText` + `link`) and a closing `footnote`.
function buildEmail({ heading, intro, rows = [], highlight, description, files = [], buttonText, link, footnote }) {
  const text = [
    heading,
    '',
    intro,
    ...(highlight ? ['', `${highlight.title}:`, highlight.body] : []),
    ...(rows.length ? ['', ...rows.map(([k, v]) => `${k}: ${v}`)] : []),
    ...(description ? ['', 'Description:', description] : []),
    ...(files.length ? ['', 'Attachments:', ...files.map((f) => `- ${f.name}${f.url ? ` (${f.url})` : ''}`)] : []),
    ...(buttonText && link ? ['', `${buttonText}: ${link}`] : []),
    ...(footnote ? ['', footnote] : []),
    '',
    'This is an automatic message from UPTMCares. Please do not reply to this email.',
  ].join('\n');

  const tone = highlight?.tone === 'danger'
    ? { bg: '#FEF2F2', border: '#FECACA', fg: '#7F1D1D' }
    : highlight?.tone === 'success'
      ? { bg: '#ECFDF5', border: '#A7F3D0', fg: '#065F46' }
      : { bg: '#F0FDFA', border: '#99F6E4', fg: '#115E59' };

  const html = `<!doctype html>
<html><body style="margin:0;background:#F4F6FA;font-family:Arial,Helvetica,sans-serif;color:#0F172A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FA;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden">
  <tr><td style="background:#12233F;color:#ffffff;padding:18px 24px;font-size:18px;font-weight:bold">UPTMCares</td></tr>
  <tr><td style="padding:24px">
    <h1 style="margin:0 0 8px;font-size:20px">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155">${escapeHtml(intro)}</p>
    ${
      highlight
        ? `<div style="margin:0 0 20px;padding:14px 16px;border-radius:10px;background:${tone.bg};border:1px solid ${tone.border};color:${tone.fg}">
      <div style="font-size:13px;font-weight:bold;margin-bottom:6px">${escapeHtml(highlight.title)}</div>
      <div style="font-size:14px;line-height:1.6;white-space:pre-wrap">${escapeHtml(highlight.body)}</div>
    </div>`
        : ''
    }
    ${
      rows.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse">
      ${rows
        .map(
          ([k, v]) => `<tr>
        <td style="padding:8px 12px 8px 0;border-bottom:1px solid #F1F5F9;color:#64748B;width:130px;vertical-align:top">${escapeHtml(k)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #F1F5F9;vertical-align:top">${escapeHtml(v)}</td></tr>`
        )
        .join('')}
    </table>`
        : ''
    }
    ${
      description
        ? `<h2 style="margin:20px 0 6px;font-size:15px">Description</h2>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#334155;white-space:pre-wrap">${escapeHtml(description)}</p>`
        : ''
    }
    ${
      files.length
        ? `<h2 style="margin:20px 0 6px;font-size:15px">Attachments (${files.length})</h2>
    <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.7">${files
      .map((f) => `<li>${f.url ? `<a href="${escapeHtml(f.url)}" style="color:#0F766E">${escapeHtml(f.name)}</a>` : escapeHtml(f.name)}</li>`)
      .join('')}</ul>`
        : ''
    }
    ${
      buttonText && link
        ? `<p style="margin:28px 0 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0F766E;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 20px;border-radius:8px">${escapeHtml(buttonText)}</a></p>`
        : ''
    }
    ${footnote ? `<p style="margin:24px 0 0;font-size:14px;line-height:1.6;color:#334155">${escapeHtml(footnote)}</p>` : ''}
  </td></tr>
  <tr><td style="padding:16px 24px;background:#F8FAFC;font-size:12px;color:#64748B">This is an automatic message from UPTMCares. Please do not reply to this email.</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  return { text, html };
}

// Cloudinary files have a public https link; local files are only listed by name
const filesOf = (complaint) =>
  (complaint.evidence || []).map((e) => ({
    name: e.originalName || e.fileName || 'Attachment',
    url: /^https?:\/\//.test(e.url || '') ? e.url : null,
  }));

// Sends one email per recipient (so no one sees the other addresses) without blocking the request
function sendToAll(recipients, subject, body) {
  if (!recipients.length) return Promise.resolve();
  return Promise.allSettled(recipients.map((to) => sendEmail({ to, subject, ...body }))).catch(() => {});
}

// Active users with this filter who have not switched email notifications off
async function optedInEmails(filter) {
  const users = await User.find({ ...filter, isActive: true, 'notificationPrefs.email': { $ne: false } }).select('email');
  return users.map((u) => u.email);
}

// ---------------------------------------------------------------------------
// New complaint that could not be routed automatically -> every administrator
export async function emailAdminsNewComplaint(complaint, { category, complainant }) {
  try {
    const recipients = uniqueEmails(await optedInEmails({ role: ROLES.ADMIN }));
    const body = buildEmail({
      heading: `New complaint ${complaint.complaintNo}`,
      intro: 'A new complaint needs you: its category has no default department, so it could not be sent to a department automatically. Please assign it.',
      rows: [
        ['Complaint no.', complaint.complaintNo],
        ['Title', complaint.title],
        ['Category', category?.name || '-'],
        ['Location', complaint.location || '-'],
        ['Submitted by', describeComplainant(complainant)],
        ['Submitted on', formatDate(complaint.createdAt)],
      ],
      description: complaint.description,
      files: filesOf(complaint),
      buttonText: 'Review and assign',
      link: complaintLink(complaint),
    });
    return sendToAll(recipients, `[UPTMCares] New complaint ${complaint.complaintNo}: ${complaint.title}`, body);
  } catch (err) {
    console.error(`[email] New complaint email failed: ${err.message}`);
  }
}

// Assigned (or reassigned) complaint -> department email, person in charge and the department's accounts
export async function emailDepartmentAssigned(
  complaint,
  { department, category, complainant, assignedBy, remark, reassigned, automatic, transferredFrom }
) {
  try {
    const accounts = await optedInEmails({ role: ROLES.DEPARTMENT, department: department._id });
    const recipients = uniqueEmails([department.email, department.personInChargeEmail, ...accounts]);
    if (!recipients.length) {
      console.warn(`[email] ${department.name} has no email address, so the assignment email for ${complaint.complaintNo} was not sent`);
      return;
    }

    // Who sent it here: the system (by category), another department, or the administrator
    const how = automatic
      ? 'Automatically, by category'
      : transferredFrom
        ? `${transferredFrom} (transferred)`
        : assignedBy?.name || 'Administrator';

    const rows = [
      ['Complaint no.', complaint.complaintNo],
      ['Title', complaint.title],
      ['Category', category?.name || '-'],
      ['Location', complaint.location || '-'],
      ['Submitted by', describeComplainant(complainant)],
      ['Submitted on', formatDate(complaint.createdAt)],
      ['Assigned to', department.name],
      ['Person in charge', department.personInCharge || '-'],
      ['Assigned by', how],
      ['Assigned on', formatDate(complaint.assignedAt || Date.now())],
    ];
    if (remark) rows.push([transferredFrom ? 'Reason for transfer' : 'Admin remark', remark]);

    let heading = `New complaint assigned to ${department.name}`;
    let intro = `Complaint ${complaint.complaintNo} has been assigned to your department. Please review it and update its status in UPTMCares.`;
    if (automatic) {
      intro = `Complaint ${complaint.complaintNo} was sent to your department automatically because of its category (${category?.name || '-'}). Please review it and update its status in UPTMCares. If it isn't for your department, transfer it to the right one.`;
    } else if (transferredFrom) {
      heading = `Complaint transferred to ${department.name}`;
      intro = `${transferredFrom} passed complaint ${complaint.complaintNo} to your department. Please review it and update its status in UPTMCares.`;
    } else if (reassigned) {
      heading = `Complaint reassigned to ${department.name}`;
      intro = `Complaint ${complaint.complaintNo} has been reassigned to your department. Please review it and update its status in UPTMCares.`;
    }

    const body = buildEmail({
      heading,
      intro,
      rows,
      description: complaint.description,
      files: filesOf(complaint),
      buttonText: 'Open complaint',
      link: complaintLink(complaint),
    });
    return sendToAll(recipients, `[UPTMCares] ${complaint.complaintNo} assigned to ${department.name}: ${complaint.title}`, body);
  } catch (err) {
    console.error(`[email] Assignment email failed: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Updates for the student or staff member who submitted the complaint.
// event: 'assigned' | 'status' | 'rejected' | 'response'
// Respects the "Email notifications" switch in the mobile app (notificationPrefs.email).
export async function emailComplainant(complaint, { event, status, remark, reason, note, message, departmentName, by, proofCount = 0 }) {
  try {
    const user = await User.findById(complaint.complainant?._id || complaint.complainant).select('name email isActive notificationPrefs');
    if (!user || !user.isActive || user.notificationPrefs?.email === false) return;

    const no = complaint.complaintNo;
    const dept = departmentName || complaint.department?.name;
    const rows = [
      ['Complaint no.', no],
      ['Title', complaint.title],
      ['Status', complaint.status],
    ];
    if (dept && event !== 'rejected') rows.push(['Handled by', dept]);
    rows.push(['Updated on', formatDate(Date.now())]);

    let subject;
    let heading;
    let intro;
    let highlight;

    if (event === 'assigned') {
      subject = `${no} is now being handled by ${dept}`;
      heading = 'Your complaint has been assigned';
      intro = `Hi ${user.name}, your complaint "${complaint.title}" has been checked and passed to ${dept}. They will update you on the progress.`;
    } else if (event === 'rejected') {
      subject = `${no} was not accepted`;
      heading = 'Your complaint was not accepted';
      intro = `Hi ${user.name}, your complaint "${complaint.title}" could not be accepted.`;
      highlight = { title: `Reason: ${reason}`, body: note, tone: 'danger' };
    } else if (event === 'response') {
      subject = `New reply on ${no}`;
      heading = 'New reply on your complaint';
      intro = `Hi ${user.name}, ${by || dept || 'the department'} replied to your complaint "${complaint.title}".`;
      highlight = { title: `Reply from ${by || dept || 'the department'}`, body: message };
    } else if (status === 'Resolved') {
      subject = `${no} has been resolved`;
      heading = 'Your complaint has been resolved';
      intro = `Hi ${user.name}, your complaint "${complaint.title}" has been resolved.${proofCount ? ` The department attached ${proofCount} proof file${proofCount > 1 ? 's' : ''} you can see in the app.` : ''} Please open the UPTMCares app and rate how it was handled. Your rating closes the complaint. If the problem is not fixed, tap "Problem not fixed" in the app instead.`;
      if (remark) highlight = { title: 'What was done', body: remark, tone: 'success' };
    } else if (status === 'Closed') {
      subject = `${no} has been closed`;
      heading = 'Your complaint has been closed';
      intro = `Hi ${user.name}, your complaint "${complaint.title}" is now closed.`;
      if (remark) highlight = { title: 'Note', body: remark };
    } else {
      subject = `${no} is now ${status}`;
      heading = `Your complaint is ${status}`;
      intro = `Hi ${user.name}, there is an update on your complaint "${complaint.title}".`;
      if (remark) highlight = { title: 'Note from the department', body: remark };
    }

    const body = buildEmail({
      heading,
      intro,
      highlight,
      rows,
      footnote: 'Open the UPTMCares app to see the full details. You can turn these emails off in the app under Profile > Email notifications.',
    });
    await sendEmail({ to: user.email, subject: `[UPTMCares] ${subject}`, ...body });
  } catch (err) {
    console.error(`[email] Complainant email failed: ${err.message}`);
  }
}
