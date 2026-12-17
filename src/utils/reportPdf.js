// The PDF version of the complaint report (Reports page > Export PDF).
// A4, UPTM logo and header on every page, summary figures, a monthly chart,
// department and category tables, a sign-off block and the full complaint list.
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.join(__dirname, '..', 'assets', 'uptm-logo.png');

// UPTM colours and the shared greys
const C = {
  navy: '#17468F',
  red: '#E11E26',
  ink: '#0F172A',
  ink2: '#334155',
  muted: '#64748B',
  line: '#E2E8F0',
  zebra: '#F6F8FB',
  panel: '#F1F5F9',
  received: '#1F5BB0', // chart: complaints received
  resolved: '#14A38B', // chart: complaints resolved
};

const PAGE = { w: 595.28, h: 841.89, m: 42 };
const TOP = 96; // content starts below the page header
const BOTTOM = PAGE.h - 56; // content ends above the footer
const WIDTH = PAGE.w - PAGE.m * 2;

const TZ = 'Asia/Kuala_Lumpur';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Date parts in Malaysia time, e.g. { d: '04', m: 'Sep', y: '2026', hh: '3', mm: '07', ap: 'pm' }
function parts(date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: false })
      .formatToParts(new Date(date)).map((x) => [x.type, x.value])
  );
  const h = Number(p.hour) % 24;
  return { d: p.day, m: MONTHS[Number(p.month) - 1], y: p.year, hh: String(h % 12 || 12), mm: p.minute, ap: h < 12 ? 'am' : 'pm' };
}
const fmtDate = (d) => {
  if (!d) return '-';
  const p = parts(d);
  return `${p.d} ${p.m} ${p.y}`;
};
const fmtDateTime = (d) => {
  const p = parts(d);
  return `${p.d} ${p.m} ${p.y}, ${p.hh}:${p.mm} ${p.ap}`;
};
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : String(v));
const rate = (resolved, received, rejected) => {
  const valid = received - rejected;
  return valid > 0 ? `${Math.round((resolved / valid) * 100)}%` : '-';
};

// Cuts text to fit a width, adding "..." when it is too long
function fit(doc, text, width) {
  let t = dash(text);
  if (doc.widthOfString(t) <= width) return t;
  while (t.length > 1 && doc.widthOfString(`${t}...`) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

export default function writeReportPdf(res, report, { generatedBy, filterText }) {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP, bottom: PAGE.h - BOTTOM, left: PAGE.m, right: PAGE.m },
    bufferPages: true, // so the header, footer and "Page x of y" can be added at the end
    info: { Title: 'UPTMCares Complaint Management Report', Author: 'UPTMCares, Universiti Poly-Tech Malaysia', Subject: filterText },
  });
  doc.pipe(res);
  const generatedAt = new Date();

  const ensureSpace = (h) => {
    if (doc.y + h > BOTTOM) {
      doc.addPage();
      doc.y = TOP;
      return true;
    }
    return false;
  };

  const sectionTitle = (title, note) => {
    ensureSpace(60);
    doc.moveDown(0.6);
    const y = doc.y;
    doc.rect(PAGE.m, y + 1, 3, 13).fill(C.red);
    doc.font('Helvetica-Bold').fontSize(12.5).fillColor(C.navy).text(title, PAGE.m + 10, y, { lineBreak: false });
    if (note) doc.font('Helvetica').fontSize(8.5).fillColor(C.muted).text(note, PAGE.m, y + 3, { width: WIDTH, align: 'right' });
    doc.y = y + 22;
  };

  // ---------- Title block ----------
  doc.y = TOP;
  doc.font('Helvetica-Bold').fontSize(21).fillColor(C.ink).text('Complaint Management Report', PAGE.m, doc.y);
  doc.font('Helvetica').fontSize(10.5).fillColor(C.muted)
    .text('Summary of complaints received through UPTMCares, the centralised complaint system of Universiti Poly-Tech Malaysia.', { width: WIDTH });
  doc.moveDown(0.8);

  // Report details panel
  const f = report.filters;
  const details = [
    ['Reporting period', f.from || f.to ? `${f.from ? fmtDate(f.from) : 'Start'} to ${f.to ? fmtDate(f.to) : 'today'}` : 'All dates'],
    ['Category', f.category ? report.byCategory[0]?.name || '-' : 'All categories'],
    ['Department', f.department ? report.byDepartment[0]?.name || '-' : 'All departments'],
    ['Generated', `${fmtDateTime(generatedAt)}${generatedBy ? `\nby ${generatedBy}` : ''}`],
  ];
  const panelY = doc.y;
  const colW = WIDTH / details.length;
  doc.roundedRect(PAGE.m, panelY, WIDTH, 52, 6).fill(C.panel);
  details.forEach(([label, value], i) => {
    const x = PAGE.m + 14 + i * colW;
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.muted).text(label.toUpperCase(), x, panelY + 11, { width: colW - 20, characterSpacing: 0.4 });
    doc.font('Helvetica').fontSize(9.5).fillColor(C.ink).text(value, x, panelY + 24, { width: colW - 20, lineGap: 1 });
  });
  doc.y = panelY + 52;

  // ---------- Key figures ----------
  sectionTitle('Key figures');
  const s = report.summary;
  const cards = [
    ['Total complaints', dash(s.total), 'received in this period', C.navy],
    ['Resolved', dash(s.resolved), 'resolved or closed', C.resolved],
    ['Still open', dash(s.open), 'waiting or in progress', C.received],
    ['Rejected', dash(s.rejected), 'not accepted', C.muted],
    ['Resolution rate', s.resolutionRate === null ? '-' : `${s.resolutionRate}%`, 'of valid complaints', C.navy],
    ['Average time to resolve', s.avgResolutionDays === null ? '-' : `${s.avgResolutionDays} days`, 'from submission', C.navy],
    ['Average rating', s.avgRating === null ? '-' : `${s.avgRating} / 5`, 'from complainant feedback', C.navy],
  ];
  const drawCards = (list, y) => {
    const gap = 10;
    const w = (WIDTH - gap * (list.length - 1)) / list.length;
    list.forEach(([label, value, hint, accent], i) => {
      const x = PAGE.m + i * (w + gap);
      doc.roundedRect(x, y, w, 62, 6).lineWidth(0.8).strokeColor(C.line).stroke();
      doc.rect(x, y + 10, 3, 42).fill(accent);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.muted).text(label.toUpperCase(), x + 12, y + 10, { width: w - 18, characterSpacing: 0.3 });
      doc.font('Helvetica-Bold').fontSize(18).fillColor(C.ink).text(value, x + 12, y + 23, { width: w - 18, lineBreak: false });
      doc.font('Helvetica').fontSize(7.5).fillColor(C.muted).text(hint, x + 12, y + 45, { width: w - 18, lineBreak: false });
    });
  };
  const cardsY = doc.y;
  drawCards(cards.slice(0, 4), cardsY);
  drawCards(cards.slice(4), cardsY + 72);
  doc.y = cardsY + 72 + 62 + 4;

  // ---------- Monthly chart ----------
  if (report.byMonth.length) {
    sectionTitle('Complaints by month', 'Received and resolved per month');
    ensureSpace(190);
    const chartY = doc.y;
    drawMonthChart(doc, report.byMonth, PAGE.m, chartY, WIDTH, 170);
    doc.y = chartY + 180;
  }

  // ---------- Tables ----------
  const groupRows = (list) => list.map((d) => [d.name, d.received, d.resolved, d.open, d.rejected, rate(d.resolved, d.received, d.rejected), dash(d.avgResolutionDays)]);
  const totalRow = (list) => {
    const sum = (k) => list.reduce((a, d) => a + d[k], 0);
    return ['Total', sum('received'), sum('resolved'), sum('open'), sum('rejected'), rate(sum('resolved'), sum('received'), sum('rejected')), dash(s.avgResolutionDays)];
  };
  const groupCols = (first) => [
    { title: first, width: 150 },
    { title: 'Received', width: 56, align: 'right' },
    { title: 'Resolved', width: 56, align: 'right' },
    { title: 'Open', width: 44, align: 'right' },
    { title: 'Rejected', width: 54, align: 'right' },
    { title: 'Resolution rate', width: 88, align: 'right' },
    { title: 'Avg days', width: WIDTH - 448, align: 'right' },
  ];

  // One department: show how each staff member did instead of a one-row department table
  if (report.byStaff) {
    ensureSpace(150); // keep the title with its table (header + a few rows)
    sectionTitle('Performance by staff', 'Complaints grouped by the staff member who handled them');
    drawTable(doc, groupCols('Staff member'), groupRows(report.byStaff), { total: totalRow(report.byStaff), ensureSpace });
  } else {
    ensureSpace(150); // keep the title with its table (header + a few rows)
    sectionTitle('Performance by department');
    drawTable(doc, groupCols('Department'), groupRows(report.byDepartment), { total: totalRow(report.byDepartment), ensureSpace });
  }

  ensureSpace(150); // keep the title with its table (header + a few rows)
  sectionTitle('Complaints by category');
  drawTable(doc, groupCols('Category'), groupRows(report.byCategory), { total: totalRow(report.byCategory), ensureSpace });

  // ---------- Sign-off ----------
  ensureSpace(110);
  doc.moveDown(1.2);
  const signY = doc.y + 10;
  const half = (WIDTH - 40) / 2;
  [['Prepared by', generatedBy || ''], ['Reviewed by', '']].forEach(([label, name], i) => {
    const x = PAGE.m + i * (half + 40);
    doc.font('Helvetica-Bold').fontSize(8).fillColor(C.muted).text(label.toUpperCase(), x, signY, { characterSpacing: 0.4 });
    doc.moveTo(x, signY + 46).lineTo(x + half, signY + 46).lineWidth(0.7).strokeColor(C.ink2).stroke();
    doc.font('Helvetica').fontSize(9).fillColor(C.ink).text(name || 'Name:', x, signY + 51);
    doc.font('Helvetica').fontSize(9).fillColor(C.muted).text('Date:', x, signY + 65);
  });
  doc.y = signY + 85;

  // ---------- Complaint list ----------
  doc.addPage();
  doc.y = TOP;
  sectionTitle('Complaint list', `${report.rows.length} complaint${report.rows.length === 1 ? '' : 's'}, oldest first`);
  if (report.rows.length) {
    drawTable(
      doc,
      [
        { title: 'No.', width: 66 },
        { title: 'Title', width: 128 },
        { title: 'Category', width: 60 },
        { title: report.byStaff ? 'Handled by' : 'Department', width: 80 },
        { title: 'Status', width: 54 },
        { title: 'Submitted', width: 61 },
        { title: 'Resolved', width: WIDTH - 449 },
      ],
      report.rows.map((r) => [r.complaintNo, r.title, r.category, report.byStaff ? r.handledBy : r.department, r.status, fmtDate(r.submitted), r.resolved ? fmtDate(r.resolved) : '-']),
      { fontSize: 8, ensureSpace }
    );
  } else {
    doc.font('Helvetica').fontSize(10).fillColor(C.muted).text('No complaints match the selected filters.', PAGE.m, doc.y);
  }

  // ---------- Header and footer on every page ----------
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const keepBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing in the footer area must not start a new page

    if (fs.existsSync(LOGO)) doc.image(LOGO, PAGE.m, 26, { height: 40 });
    else doc.font('Helvetica-Bold').fontSize(16).fillColor(C.navy).text('UPTM', PAGE.m, 36);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(C.navy).text('UPTMCares', PAGE.m, 30, { width: WIDTH, align: 'right' });
    doc.font('Helvetica').fontSize(8.5).fillColor(C.muted).text('Centralised Complaint Management System', PAGE.m, 47, { width: WIDTH, align: 'right' });
    doc.rect(PAGE.m, 74, WIDTH, 1.5).fill(C.navy);
    doc.rect(PAGE.m, 74, 60, 1.5).fill(C.red);

    const fy = PAGE.h - 38;
    doc.moveTo(PAGE.m, fy - 8).lineTo(PAGE.w - PAGE.m, fy - 8).lineWidth(0.6).strokeColor(C.line).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(C.muted)
      .text(`UPTMCares Complaint Management Report  |  Generated ${fmtDateTime(generatedAt)}  |  For internal use only`, PAGE.m, fy, { width: WIDTH - 80, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, PAGE.m, fy, { width: WIDTH, align: 'right', lineBreak: false });

    doc.page.margins.bottom = keepBottom;
  }

  doc.end();
}

// Table with a navy header row (repeated on every page), striped rows and an optional bold total row
function drawTable(doc, cols, rows, { total, fontSize = 9, ensureSpace }) {
  const rowH = fontSize + 10;
  const x0 = PAGE.m;
  const tableW = cols.reduce((a, c) => a + c.width, 0);

  const header = () => {
    const y = doc.y;
    doc.rect(x0, y, tableW, rowH + 2).fill(C.navy);
    let x = x0;
    doc.font('Helvetica-Bold').fontSize(fontSize - 0.5).fillColor('#FFFFFF');
    cols.forEach((c) => {
      doc.text(fit(doc, c.title, c.width - 12), x + 6, y + 6, { width: c.width - 12, align: c.align || 'left', lineBreak: false });
      x += c.width;
    });
    doc.y = y + rowH + 2;
  };

  const row = (cells, i, bold) => {
    if (ensureSpace(rowH + 2)) header();
    const y = doc.y;
    if (bold) doc.rect(x0, y, tableW, rowH).fill(C.panel);
    else if (i % 2 === 1) doc.rect(x0, y, tableW, rowH).fill(C.zebra);
    let x = x0;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize).fillColor(C.ink);
    cells.forEach((cell, j) => {
      const c = cols[j];
      doc.text(fit(doc, cell, c.width - 12), x + 6, y + 5, { width: c.width - 12, align: c.align || 'left', lineBreak: false });
      x += c.width;
    });
    doc.moveTo(x0, y + rowH).lineTo(x0 + tableW, y + rowH).lineWidth(0.5).strokeColor(C.line).stroke();
    doc.y = y + rowH;
  };

  ensureSpace(rowH * 3);
  header();
  rows.forEach((r, i) => row(r, i, false));
  if (total) row(total, rows.length, true);
  doc.y += 6;
}

// Grouped bar chart: received and resolved for each month, on one axis starting at zero
function drawMonthChart(doc, months, x, y, w, h) {
  const legendH = 18;
  const axisW = 26;
  const labelH = 16;
  const plot = { x: x + axisW, y: y + legendH, w: w - axisW, h: h - legendH - labelH };
  const max = Math.max(1, ...months.map((m) => Math.max(m.received, m.resolved)));
  const step = Math.max(1, Math.ceil(max / 4 / (max > 20 ? 5 : 1)) * (max > 20 ? 5 : 1));
  const top = Math.ceil((max * 1.12) / step) * step; // a little room above the tallest bar for its label
  const yOf = (v) => plot.y + plot.h - (v / top) * plot.h;

  // Legend (top right)
  const legend = [['Received', C.received], ['Resolved', C.resolved]];
  let lx = x + w;
  doc.font('Helvetica').fontSize(8.5);
  [...legend].reverse().forEach(([label, color]) => {
    lx -= doc.widthOfString(label) + 4;
    doc.fillColor(C.ink2).text(label, lx, y + 1, { lineBreak: false });
    lx -= 14;
    doc.roundedRect(lx, y + 2, 9, 9, 2).fill(color);
    lx -= 14;
  });

  // Grid lines and y-axis numbers
  for (let v = 0; v <= top; v += step) {
    const gy = yOf(v);
    doc.moveTo(plot.x, gy).lineTo(plot.x + plot.w, gy).lineWidth(v === 0 ? 0.8 : 0.4).strokeColor(v === 0 ? '#94A3B8' : C.line).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(C.muted).text(String(v), x, gy - 4, { width: axisW - 6, align: 'right', lineBreak: false });
  }

  // Bars: two per month with a small gap, rounded at the top only
  const slot = plot.w / months.length;
  const barW = Math.min(18, (slot * 0.62) / 2);
  months.forEach((m, i) => {
    const cx = plot.x + slot * i + slot / 2;
    [[m.received, C.received, cx - barW - 1], [m.resolved, C.resolved, cx + 1]].forEach(([v, color, bx]) => {
      if (v <= 0) return;
      const by = yOf(v);
      const bh = plot.y + plot.h - by;
      const r = Math.min(2.5, bh / 2, barW / 2);
      doc.save()
        .moveTo(bx, plot.y + plot.h)
        .lineTo(bx, by + r)
        .quadraticCurveTo(bx, by, bx + r, by)
        .lineTo(bx + barW - r, by)
        .quadraticCurveTo(bx + barW, by, bx + barW, by + r)
        .lineTo(bx + barW, plot.y + plot.h)
        .closePath()
        .fill(color)
        .restore();
    });
    // Value above the received bar only, so the chart stays readable
    if (m.received > 0) {
      doc.font('Helvetica').fontSize(7).fillColor(C.ink2)
        .text(String(m.received), cx - barW - 1 - 6, yOf(m.received) - 10, { width: barW + 12, align: 'center', lineBreak: false });
    }
    doc.font('Helvetica').fontSize(7.5).fillColor(C.muted)
      .text(m.label, plot.x + slot * i, plot.y + plot.h + 5, { width: slot, align: 'center', lineBreak: false });
  });
}
