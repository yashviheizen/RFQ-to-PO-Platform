// ---------------------------------------------------------------------------
// PO vs Quote Mismatch Report.
//
// One model, three renderings: the printable PDF the customer receives, the
// summary text that prefills the covering email, and the attachment metadata
// the compose window shows on its chip. Every one of them is derived from the
// SAME verification fields the comparison table on screen is drawn from, so the
// report can never disagree with what the user is looking at.
// ---------------------------------------------------------------------------

import type { SalesOrder, VerificationField } from '@/types';
import { COMPANY_ADDRESS, COMPANY_NAME } from '@/lib/brand';
import { officeName } from '@/data/offices';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import { VERIFICATION_STATUS } from '@/lib/labels';
import { PdfDoc, byteSizeLabel, downloadPdf, wrapText, type PdfColor } from '@/lib/pdf';
import { poReceivedAtOf, slaDueAt } from '@/lib/sla';
import { FIELD_RESOLUTION_META, fieldResolution, isFieldResolved } from '@/lib/verification';

export interface MismatchReport {
  reportNo: string;
  fileName: string;
  generatedAt: string;
  generatedBy: string;
  so: SalesOrder;
  /** Fields that reconcile — originally matched, or a mismatch since resolved. */
  matched: VerificationField[];
  /** Fields that still do not reconcile. */
  mismatched: VerificationField[];
}

export function mismatchReportFileName(so: SalesOrder): string {
  return `Mismatch-Report-${so.poNumber.replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf`;
}

export function buildMismatchReport(
  so: SalesOrder,
  generatedBy: string,
  generatedAt: string
): MismatchReport {
  const fields = so.verificationFields ?? [];
  return {
    reportNo: `MMR/${so.poNumber.replace(/[^A-Za-z0-9]+/g, '-')}`,
    fileName: mismatchReportFileName(so),
    generatedAt,
    generatedBy,
    so,
    matched: fields.filter(isFieldResolved),
    mismatched: fields.filter((f) => !isFieldResolved(f)),
  };
}

/** One bullet per unreconciled field — the mismatch summary used in email bodies. */
export function mismatchSummaryLines(report: MismatchReport): string {
  return report.mismatched
    .map((f) => `• ${f.label}: quotation shows "${f.quoteValue}", your PO shows "${f.poValue}"`)
    .join('\n');
}

/** "3 of 7 fields match — 4 still to reconcile." */
export function mismatchSummarySentence(report: MismatchReport): string {
  const total = report.matched.length + report.mismatched.length;
  const n = report.mismatched.length;
  return `${report.matched.length} of ${total} field${total === 1 ? '' : 's'} match — ` +
    `${n} field${n === 1 ? '' : 's'} still to reconcile.`;
}

// ---------- PDF rendering ----------

const INK: PdfColor = [0.11, 0.13, 0.18];
const MUTED: PdfColor = [0.42, 0.45, 0.5];
const BRAND: PdfColor = [0.04, 0.32, 0.66];
const DANGER: PdfColor = [0.74, 0.11, 0.22];
const OK: PdfColor = [0.02, 0.45, 0.32];
const HEAD_BG: PdfColor = [0.95, 0.96, 0.97];
const HAIRLINE: PdfColor = [0.87, 0.89, 0.91];

const COLUMNS = [
  { header: 'Field', width: 118 },
  { header: 'Accepted Quotation Value', width: 150 },
  { header: 'Customer PO Value', width: 150 },
  { header: 'Status', width: 89 },
];

const CELL_SIZE = 8.5;
const CELL_LEADING = 11;

export function renderMismatchReportPdf(report: MismatchReport): Uint8Array {
  const doc = new PdfDoc(44);
  const so = report.so;
  const receivedAt = poReceivedAtOf(so);

  // ---- Letterhead ----
  doc.line(COMPANY_NAME, { size: 12, bold: true, color: BRAND, leading: 15 });
  doc.line(`${COMPANY_ADDRESS.line1}, ${COMPANY_ADDRESS.line2}`, { size: 8, color: MUTED, leading: 10 });
  doc.line(
    `Tel ${COMPANY_ADDRESS.phone} · ${COMPANY_ADDRESS.email} · GSTIN ${COMPANY_ADDRESS.gstin}`,
    { size: 8, color: MUTED, leading: 13 }
  );
  doc.rule({ color: BRAND, width: 1.1 });
  doc.down(18);

  // ---- Title ----
  doc.line('PO vs QUOTE MISMATCH REPORT', { size: 16, bold: true, color: INK, leading: 19 });
  doc.line(
    `Report No. ${report.reportNo} · Generated ${formatDateTime(report.generatedAt)} by ${report.generatedBy}`,
    { size: 8.5, color: MUTED, leading: 18 }
  );

  // ---- Record details ----
  sectionHeading(doc, 'Record Details');
  keyValue(doc, 'Customer', `${so.customerName} (${so.customerCode})`);
  keyValue(doc, 'PO Number', `${so.poNumber}   ·   PO Date ${formatDate(so.poDate)}`);
  keyValue(doc, 'Quotation No.', so.quotationNumber ?? '—');
  keyValue(doc, 'Sales Order No.', so.number);
  keyValue(doc, 'Sales Office', `${officeName(so.officeId)}   ·   Owner ${so.owner}`);
  if (receivedAt) {
    keyValue(doc, 'PO Received', formatDateTime(receivedAt));
    keyValue(doc, 'Due Date', formatDateTime(slaDueAt(receivedAt)));
  }
  keyValue(doc, 'Verification', VERIFICATION_STATUS[so.verificationStatus].label, {
    color: so.verificationStatus === 'verified' ? OK : DANGER,
  });
  doc.down(6);

  // ---- Summary ----
  sectionHeading(doc, 'Summary');
  paragraph(doc, mismatchSummarySentence(report), { size: 9.5, leading: 14 });
  doc.down(6);

  // ---- Mismatched fields ----
  sectionHeading(doc, `Mismatched Fields (${report.mismatched.length})`, DANGER);
  if (report.mismatched.length === 0) {
    doc.line('No outstanding mismatches — every field reconciles.', { size: 9, color: MUTED, leading: 14 });
  } else {
    fieldTable(doc, report.mismatched, true);
  }
  doc.down(10);

  // ---- Matched fields ----
  sectionHeading(doc, `Matched & Resolved Fields (${report.matched.length})`, OK);
  if (report.matched.length === 0) {
    doc.line('No fields have been reconciled yet.', { size: 9, color: MUTED, leading: 14 });
  } else {
    fieldTable(doc, report.matched, false);
  }
  doc.down(14);

  // ---- Footer note ----
  doc.ensure(46);
  doc.rule({ color: HAIRLINE });
  doc.down(9);
  paragraph(
    doc,
    report.mismatched.length > 0
      ? 'Sales Order generation stays blocked until every mismatch above is resolved and the record becomes Verified.'
      : 'Every field reconciles — the record is Verified and the Sales Order can be generated.',
    { size: 8.5, bold: true, color: report.mismatched.length > 0 ? DANGER : OK, leading: 12 }
  );
  paragraph(
    doc,
    `System-generated from the ${COMPANY_NAME} RFQ to PO platform. Values are taken from the accepted quotation and the customer's Purchase Order as received.`,
    { size: 7.5, color: MUTED, leading: 10 }
  );

  return doc.build();
}

/** Body text wrapped to the content width — never runs past the right margin. */
function paragraph(
  doc: PdfDoc,
  text: string,
  o: { size?: number; bold?: boolean; color?: PdfColor; leading?: number } = {}
): void {
  const size = o.size ?? 9;
  for (const l of wrapText(text, doc.contentWidth, size, o.bold)) {
    doc.line(l, { size, bold: o.bold, color: o.color, leading: o.leading });
  }
}

function sectionHeading(doc: PdfDoc, text: string, color: PdfColor = MUTED): void {
  doc.ensure(30);
  doc.line(text.toUpperCase(), { size: 8.5, bold: true, color, leading: 13 });
  doc.rule({ color: HAIRLINE });
  doc.down(7);
}

function keyValue(doc: PdfDoc, label: string, value: string, o: { color?: PdfColor } = {}): void {
  const baseline = doc.row(9, 13);
  doc.textAt(label, doc.left, baseline, { size: 9, color: MUTED });
  doc.textAt(value, doc.left + 104, baseline, { size: 9, bold: true, color: o.color ?? INK });
}

/**
 * The comparison table, one row per field. Rows wrap rather than clip, so a
 * long delivery term or address is reported in full; `flagged` prints the PO
 * column in red, matching how the on-screen table marks the offending side.
 */
function fieldTable(doc: PdfDoc, fields: VerificationField[], flagged: boolean): void {
  doc.ensure(34);
  const headBaseline = doc.row(8, 16);
  doc.rect(doc.left, headBaseline - 4.5, doc.contentWidth, 16, HEAD_BG);
  let hx = doc.left + 5;
  for (const col of COLUMNS) {
    doc.textAt(col.header, hx, headBaseline, { size: 7.5, bold: true, color: MUTED });
    hx += col.width;
  }
  doc.rule({ y: headBaseline - 4.5, color: HAIRLINE });

  for (const f of fields) {
    const cells = [f.label, f.quoteValue, f.poValue, FIELD_RESOLUTION_META[fieldResolution(f)].label];
    const wrapped = cells.map((text, i) => wrapText(text || '—', COLUMNS[i].width - 10, CELL_SIZE, i === 0));
    const rows = Math.max(...wrapped.map((w) => w.length));
    const height = rows * CELL_LEADING + 7;

    doc.ensure(height + 2);
    const top = doc.y;
    let cx = doc.left + 5;
    wrapped.forEach((lines, i) => {
      lines.forEach((text, li) => {
        doc.textAt(text, cx, top - CELL_LEADING - li * CELL_LEADING, {
          size: CELL_SIZE,
          bold: i === 0,
          color: flagged && i === 2 ? DANGER : i === 3 ? MUTED : INK,
        });
      });
      cx += COLUMNS[i].width;
    });
    doc.down(height);
    doc.rule({ color: HAIRLINE });
  }
}

/** Renders and saves the report; returns the bytes so callers can size the chip. */
export function downloadMismatchReport(report: MismatchReport): Uint8Array {
  const bytes = renderMismatchReportPdf(report);
  downloadPdf(report.fileName, bytes);
  return bytes;
}

/** Size label for the compose-window attachment chip. */
export function mismatchReportSizeLabel(report: MismatchReport): string {
  return byteSizeLabel(renderMismatchReportPdf(report));
}
