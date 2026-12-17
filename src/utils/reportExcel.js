// The Excel version of the complaint report (Reports page > Export Excel).
// Every sheet has the UPTM logo and a title block. Tables have styled headers, filters,
// frozen header rows, live formulas (rates, totals, days to resolve) and print settings.
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.join(__dirname, '..', 'assets', 'uptm-logo.png');

const C = {
  navy: 'FF17468F',
  red: 'FFE11E26',
  ink: 'FF0F172A',
  muted: 'FF64748B',
  line: 'FFE2E8F0',
  zebra: 'FFF6F8FB',
  panel: 'FFF1F5F9',
  white: 'FFFFFFFF',
};
const STATUS = {
  Submitted: ['FFE2E8F0', 'FF334155'],
  Assigned: ['FFDBEAFE', 'FF1E40AF'],
  'In Progress': ['FFFEF3C7', 'FF92400E'],
  Resolved: ['FFD1FAE5', 'FF065F46'],
  Closed: ['FFEDE9FE', 'FF5B21B6'],
  Rejected: ['FFFEE2E2', 'FF991B1B'],
};

const FONT = 'Calibri';
const TZ = 'Asia/Kuala_Lumpur';
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = { style: 'thin', color: { argb: C.line } };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "24 Oct 2026, 3:07 pm" in Malaysia time
function fmtDateTime(date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: false })
      .formatToParts(date).map((x) => [x.type, x.value])
  );
  const h = Number(p.hour) % 24;
  return `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${h % 12 || 12}:${p.minute} ${h < 12 ? 'am' : 'pm'}`;
}
const fmtDate = (s) => {
  const [y, m, d] = String(s).slice(0, 10).split('-');
  return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
};
// Excel shows dates in the computer's time; shift to Malaysia time so the day is right
const toLocalDate = (d) => (d ? new Date(new Date(d).getTime() + 8 * 3600000) : null);

export default async function writeReportExcel(res, report, { generatedBy }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'UPTMCares';
  wb.company = 'Universiti Poly-Tech Malaysia';
  wb.title = 'UPTMCares Complaint Management Report';
  wb.created = new Date();
  const logoId = fs.existsSync(LOGO) ? wb.addImage({ filename: LOGO, extension: 'png' }) : null;
  const generatedAt = new Date();

  const f = report.filters;
  const period = f.from || f.to ? `${f.from ? fmtDate(f.from) : 'Start'} to ${f.to ? fmtDate(f.to) : 'today'}` : 'All dates';
  const subtitle = `${period}  |  Generated ${fmtDateTime(generatedAt)}${generatedBy ? ` by ${generatedBy}` : ''}`;

  // New sheet with the logo, a title and the report period. Returns the first free row (8).
  const newSheet = (name, title, widths, { landscape = false } = {}) => {
    const ws = wb.addWorksheet(name, {
      views: [{ showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
      headerFooter: { oddFooter: '&L&8UPTMCares Complaint Management Report - For internal use only&R&8Page &P of &N' },
    });
    ws.columns = widths.map((width) => ({ width }));
    ws.properties.defaultRowHeight = 18;
    [1, 2, 3, 4].forEach((r) => { ws.getRow(r).height = 17; });
    if (logoId !== null) ws.addImage(logoId, { tl: { col: 0.15, row: 0.3 }, ext: { width: 170, height: 70 }, editAs: 'absolute' });

    const last = widths.length;
    ws.mergeCells(2, 3, 2, last);
    ws.mergeCells(3, 3, 3, last);
    const brand = ws.getCell(2, 3);
    brand.value = 'UPTMCares';
    brand.font = { name: FONT, size: 14, bold: true, color: { argb: C.navy } };
    brand.alignment = { horizontal: 'right' };
    const tag = ws.getCell(3, 3);
    tag.value = 'Centralised Complaint Management System';
    tag.font = { name: FONT, size: 9, color: { argb: C.muted } };
    tag.alignment = { horizontal: 'right' };
    // Navy line with a red accent under the header
    for (let c = 1; c <= last; c += 1) ws.getCell(5, c).border = { top: { style: 'medium', color: { argb: c === 1 ? C.red : C.navy } } };
    ws.getRow(5).height = 6;

    ws.mergeCells(6, 1, 6, last);
    ws.mergeCells(7, 1, 7, last);
    const t = ws.getCell(6, 1);
    t.value = title;
    t.font = { name: FONT, size: 16, bold: true, color: { argb: C.ink } };
    ws.getRow(6).height = 24;
    const sub = ws.getCell(7, 1);
    sub.value = subtitle;
    sub.font = { name: FONT, size: 9.5, color: { argb: C.muted } };
    return { ws, row: 9 };
  };

  // Table: navy header, striped rows, borders. cols: [{ header, key, align?, numFmt? }]
  // rows: arrays of values (a value can be { formula, result }). Returns { first, last } data rows.
  const table = (ws, startRow, cols, rows, { total, statusCol } = {}) => {
    const head = ws.getRow(startRow);
    cols.forEach((c, i) => {
      const cell = head.getCell(i + 1);
      cell.value = c.header;
      cell.font = { name: FONT, size: 10, bold: true, color: { argb: C.white } };
      cell.fill = fill(C.navy);
      cell.alignment = { horizontal: c.align || 'left', vertical: 'middle', wrapText: true };
      cell.border = { bottom: thin };
    });
    head.height = 22;

    rows.forEach((values, r) => {
      const row = ws.getRow(startRow + 1 + r);
      values.forEach((v, i) => {
        const cell = row.getCell(i + 1);
        cell.value = typeof v === 'function' ? v(startRow + 1 + r) : v;
        cell.font = { name: FONT, size: 10, color: { argb: C.ink } };
        cell.alignment = { horizontal: cols[i].align || 'left', vertical: 'middle' };
        if (cols[i].numFmt) cell.numFmt = cols[i].numFmt;
        if (r % 2 === 1) cell.fill = fill(C.zebra);
        cell.border = { bottom: thin };
      });
      if (statusCol !== undefined) {
        const cell = row.getCell(statusCol + 1);
        const [bg, fg] = STATUS[cell.value] || [];
        if (bg) {
          cell.fill = fill(bg);
          cell.font = { name: FONT, size: 10, bold: true, color: { argb: fg } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }
      }
    });

    const first = startRow + 1;
    const last = startRow + rows.length;
    if (total) {
      const row = ws.getRow(last + 1);
      total(first, last).forEach((v, i) => {
        const cell = row.getCell(i + 1);
        cell.value = v;
        cell.font = { name: FONT, size: 10, bold: true, color: { argb: C.ink } };
        cell.fill = fill(C.panel);
        cell.alignment = { horizontal: cols[i].align || 'left', vertical: 'middle' };
        if (cols[i].numFmt) cell.numFmt = cols[i].numFmt;
        cell.border = { top: { style: 'thin', color: { argb: C.navy } }, bottom: { style: 'thin', color: { argb: C.navy } } };
      });
    }
    return { first, last };
  };

  const s = report.summary;

  // ---------- Summary ----------
  {
    const { ws, row } = newSheet('Summary', 'Complaint Management Report', [26, 22, 4, 26, 22]);
    const section = (r, col, text) => {
      const cell = ws.getCell(r, col);
      cell.value = text;
      cell.font = { name: FONT, size: 12, bold: true, color: { argb: C.navy } };
      cell.border = { left: { style: 'thick', color: { argb: C.red } } };
    };
    const pair = (r, col, label, value, numFmt) => {
      const a = ws.getCell(r, col);
      const b = ws.getCell(r, col + 1);
      a.value = label;
      a.font = { name: FONT, size: 10, color: { argb: C.muted } };
      b.value = value;
      b.font = { name: FONT, size: 11, bold: true, color: { argb: C.ink } };
      b.alignment = { horizontal: 'right' };
      if (numFmt) b.numFmt = numFmt;
      [a, b].forEach((c) => { c.border = { bottom: thin }; c.fill = fill(C.panel); });
    };

    section(row, 1, 'Report details');
    pair(row + 1, 1, 'Reporting period', period);
    pair(row + 2, 1, 'Category', f.category ? report.byCategory[0]?.name || '-' : 'All categories');
    pair(row + 3, 1, 'Department', f.department ? report.byDepartment[0]?.name || '-' : 'All departments');
    pair(row + 4, 1, 'Generated on', fmtDateTime(generatedAt));
    pair(row + 5, 1, 'Generated by', generatedBy || '-');

    section(row, 4, 'Key figures');
    pair(row + 1, 4, 'Total complaints', s.total, '#,##0');
    pair(row + 2, 4, 'Resolved (incl. closed)', s.resolved, '#,##0');
    pair(row + 3, 4, 'Still open', s.open, '#,##0');
    pair(row + 4, 4, 'Rejected', s.rejected, '#,##0');
    pair(row + 5, 4, 'Resolution rate', s.resolutionRate === null ? '-' : s.resolutionRate / 100, '0%');
    pair(row + 6, 4, 'Average time to resolve', s.avgResolutionDays ?? '-', '0.0 "days"');
    pair(row + 7, 4, 'Average rating', s.avgRating ?? '-', '0.0 "/ 5"');

    const note = ws.getCell(row + 9, 1);
    ws.mergeCells(row + 9, 1, row + 9, 5);
    note.value = `Resolution rate = resolved ÷ (received − rejected). The other sheets break these figures down by ${report.byStaff ? 'staff member' : 'department'}, category and month, and list every complaint.`;
    note.font = { name: FONT, size: 9, italic: true, color: { argb: C.muted } };
    note.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(row + 9).height = 30;

    // Sign-off
    const signRow = row + 12;
    [[1, 'Prepared by', generatedBy || ''], [4, 'Reviewed by', '']].forEach(([col, label, name]) => {
      const l = ws.getCell(signRow, col);
      l.value = label.toUpperCase();
      l.font = { name: FONT, size: 9, bold: true, color: { argb: C.muted } };
      ws.getRow(signRow + 1).height = 30;
      [col, col + 1].forEach((c) => { ws.getCell(signRow + 2, c).border = { top: { style: 'thin', color: { argb: C.ink } } }; });
      const n = ws.getCell(signRow + 2, col);
      n.value = name || 'Name:';
      n.font = { name: FONT, size: 10, color: { argb: C.ink } };
      const d = ws.getCell(signRow + 3, col);
      d.value = 'Date:';
      d.font = { name: FONT, size: 10, color: { argb: C.muted } };
    });
  }

  // ---------- By department / By category ----------
  const groupSheet = (name, title, firstHeader, list) => {
    const { ws, row } = newSheet(name, title, [32, 12, 12, 12, 12, 17, 22]);
    const cols = [
      { header: firstHeader },
      { header: 'Received', align: 'right', numFmt: '#,##0' },
      { header: 'Resolved', align: 'right', numFmt: '#,##0' },
      { header: 'Open', align: 'right', numFmt: '#,##0' },
      { header: 'Rejected', align: 'right', numFmt: '#,##0' },
      { header: 'Resolution rate', align: 'right', numFmt: '0%' },
      { header: 'Avg days to resolve', align: 'right', numFmt: '0.0' },
    ];
    const rateOf = (resolved, received, rejected) => (received - rejected > 0 ? resolved / (received - rejected) : '');
    const rows = list.map((d) => [
      d.name, d.received, d.resolved, d.open, d.rejected,
      (r) => ({ formula: `IFERROR(C${r}/(B${r}-E${r}),"")`, result: rateOf(d.resolved, d.received, d.rejected) }),
      d.avgResolutionDays ?? '',
    ]);
    const sum = (k) => list.reduce((a, d) => a + d[k], 0);
    table(ws, row, cols, rows, {
      total: (a, b) => [
        'Total',
        { formula: `SUM(B${a}:B${b})`, result: sum('received') },
        { formula: `SUM(C${a}:C${b})`, result: sum('resolved') },
        { formula: `SUM(D${a}:D${b})`, result: sum('open') },
        { formula: `SUM(E${a}:E${b})`, result: sum('rejected') },
        { formula: `IFERROR(C${b + 1}/(B${b + 1}-E${b + 1}),"")`, result: rateOf(sum('resolved'), sum('received'), sum('rejected')) },
        s.avgResolutionDays ?? '',
      ],
    });
    ws.views = [{ state: 'frozen', ySplit: row, showGridLines: false }];
  };
  // One department: how each staff member did, instead of a one-row department sheet
  if (report.byStaff) groupSheet('By staff', 'Performance by staff', 'Staff member', report.byStaff);
  else groupSheet('By department', 'Performance by department', 'Department', report.byDepartment);
  groupSheet('By category', 'Complaints by category', 'Category', report.byCategory);

  // ---------- By month ----------
  {
    const { ws, row } = newSheet('By month', 'Complaints by month', [20, 14, 14, 16]);
    const rows = report.byMonth.map((m) => [
      m.label, m.received, m.resolved,
      (r) => ({ formula: `IFERROR(C${r}/B${r},"")`, result: m.received ? m.resolved / m.received : '' }),
    ]);
    const sum = (k) => report.byMonth.reduce((a, m) => a + m[k], 0);
    table(ws, row, [
      { header: 'Month' },
      { header: 'Received', align: 'right', numFmt: '#,##0' },
      { header: 'Resolved', align: 'right', numFmt: '#,##0' },
      { header: 'Resolved share', align: 'right', numFmt: '0%' },
    ], rows, {
      total: (a, b) => [
        'Total',
        { formula: `SUM(B${a}:B${b})`, result: sum('received') },
        { formula: `SUM(C${a}:C${b})`, result: sum('resolved') },
        { formula: `IFERROR(C${b + 1}/B${b + 1},"")`, result: sum('received') ? sum('resolved') / sum('received') : '' },
      ],
    });
    ws.views = [{ state: 'frozen', ySplit: row, showGridLines: false }];
  }

  // ---------- Complaint list ----------
  {
    const { ws, row } = newSheet('Complaints', 'Complaint list', [16, 44, 16, 26, 14, 14, 14, 17, 10], { landscape: true });
    const rows = report.rows.map((c) => [
      c.complaintNo, c.title, c.category, report.byStaff ? c.handledBy : c.department, c.status,
      toLocalDate(c.submitted), toLocalDate(c.resolved) || '',
      (r) => ({ formula: `IF(G${r}="","",ROUND(G${r}-F${r},1))`, result: c.resolved ? Math.round(((new Date(c.resolved) - new Date(c.submitted)) / 86400000) * 10) / 10 : '' }),
      c.rating ?? '',
    ]);
    const { last } = table(ws, row, [
      { header: 'Complaint no.' },
      { header: 'Title' },
      { header: 'Category' },
      { header: report.byStaff ? 'Handled by' : 'Department' },
      { header: 'Status', align: 'center' },
      { header: 'Submitted', align: 'right', numFmt: 'dd mmm yyyy' },
      { header: 'Resolved', align: 'right', numFmt: 'dd mmm yyyy' },
      { header: 'Days to resolve', align: 'right', numFmt: '0.0' },
      { header: 'Rating', align: 'center', numFmt: '0' },
    ], rows, { statusCol: 4 });
    ws.views = [{ state: 'frozen', ySplit: row, showGridLines: false }];
    if (rows.length) ws.autoFilter = { from: { row, column: 1 }, to: { row: last, column: 9 } };
    ws.pageSetup.printTitlesRow = `${row}:${row}`;
  }

  await wb.xlsx.write(res);
  res.end();
}
