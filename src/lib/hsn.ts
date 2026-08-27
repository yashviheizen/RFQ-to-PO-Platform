import type { ExciseRegister, Hsn, ItemCode } from '@/types';

// ---------- Excise register ----------

export const EXCISE_REGISTERS: { value: ExciseRegister; label: string }[] = [
  { value: 'not_applicable', label: 'Not Applicable' },
  { value: 'rg23a_part_i', label: 'RG23A Part I' },
  { value: 'rg23a_part_ii', label: 'RG23A Part II' },
  { value: 'rg23c_part_i', label: 'RG23C Part I' },
  { value: 'rg23c_part_ii', label: 'RG23C Part II' },
  { value: 'rg1', label: 'RG1' },
  { value: 'dsa', label: 'DSA' },
];

export function exciseRegisterLabel(v: ExciseRegister | undefined): string {
  return EXCISE_REGISTERS.find((r) => r.value === v)?.label ?? 'Not Applicable';
}

// ---------- Rates ----------

/**
 * The GST a line carries. Intra-state splits into CGST + SGST and inter-state
 * charges IGST; both come to the same number, so a document line — which has a
 * single GST% — reads IGST where it is set and the split otherwise.
 */
export function totalGstPct(h: Pick<Hsn, 'cgstPct' | 'sgstPct' | 'igstPct'>): number {
  return h.igstPct || h.cgstPct + h.sgstPct;
}

/**
 * Everything charged on the line as a percentage of value: GST plus any cess.
 * This is what flows into `LineItem.taxPct` when an item is selected.
 */
export function applicableTaxPct(h: Pick<Hsn, 'cgstPct' | 'sgstPct' | 'igstPct' | 'cessPct'>): number {
  return totalGstPct(h) + (h.cessPct || 0);
}

// ---------- Resolution ----------

/**
 * The HSN record behind an item. Prefers the stored link and falls back to the
 * HSN/SAC number, so codes released before the link existed — and rows arriving
 * through bulk paste, which only carry the number — still resolve.
 */
export function hsnForItem(item: Pick<ItemCode, 'hsnId' | 'hsnCode'> | undefined, hsn: Hsn[]): Hsn | undefined {
  if (!item) return undefined;
  if (item.hsnId) {
    const byId = hsn.find((h) => h.id === item.hsnId);
    if (byId) return byId;
  }
  const code = item.hsnCode?.trim();
  if (!code) return undefined;
  return hsn.find((h) => h.code.trim() === code);
}

/** Label for a picker: "9026 — Instruments for measuring flow…". */
export function hsnOptionLabel(h: Hsn): string {
  const desc = h.description.length > 46 ? `${h.description.slice(0, 46)}…` : h.description;
  return `${h.code} — ${desc}`;
}

// ---------- Form defaults & validation ----------

export function emptyHsn(): Hsn {
  return {
    id: '',
    internalCode: '',
    code: '',
    description: '',
    glAccount: '',
    cgstPct: 9,
    cgstGl: '',
    sgstPct: 9,
    sgstGl: '',
    igstPct: 18,
    igstGl: '',
    cessPct: 0,
    cessGl: '',
    exciseRegister: 'not_applicable',
    active: true,
  };
}

/** Which form section each field sits in, so a failure can unfold its band. */
export type HsnBand = 'basic' | 'rates' | 'accounting';
export const HSN_FIELD_BAND: Record<string, HsnBand> = {
  internalCode: 'basic',
  code: 'basic',
  description: 'basic',
  cgstPct: 'rates',
  sgstPct: 'rates',
  igstPct: 'rates',
  cessPct: 'rates',
  glAccount: 'accounting',
  cgstGl: 'accounting',
  sgstGl: 'accounting',
  igstGl: 'accounting',
  cessGl: 'accounting',
};

const PCT_FIELDS: { key: 'cgstPct' | 'sgstPct' | 'igstPct' | 'cessPct'; label: string }[] = [
  { key: 'cgstPct', label: 'CGST' },
  { key: 'sgstPct', label: 'SGST' },
  { key: 'igstPct', label: 'IGST' },
  { key: 'cessPct', label: 'Cess' },
];

/**
 * `all` is the rest of the master, used to keep Internal Code and HSN/SAC No.
 * unique: one record per classification is what lets many items share it.
 */
export function validateHsn(form: Hsn, all: Hsn[]): Record<string, string> {
  const e: Record<string, string> = {};
  const others = all.filter((h) => h.id !== form.id);

  const internal = form.internalCode.trim();
  if (!internal) e.internalCode = 'Internal code is required';
  else if (others.some((h) => h.internalCode.trim().toLowerCase() === internal.toLowerCase()))
    e.internalCode = 'Another record already uses this internal code';

  const code = form.code.trim();
  if (!code) e.code = 'HSN/SAC No. is required';
  else if (!/^\d{4,8}$/.test(code)) e.code = 'Enter a valid 4-8 digit HSN/SAC number';
  else if (others.some((h) => h.code.trim() === code))
    e.code = 'This HSN/SAC number already exists — link items to that record instead';

  if (!form.description.trim()) e.description = 'Description is required';

  for (const { key, label } of PCT_FIELDS) {
    const v = form[key];
    if (v === null || v === undefined || Number.isNaN(v)) e[key] = `${label} % is required`;
    else if (v < 0 || v > 100) e[key] = `${label} % must be between 0 and 100`;
  }

  if (!form.glAccount.trim()) e.glAccount = 'GL A/c is required';
  if (form.cgstPct > 0 && !form.cgstGl.trim()) e.cgstGl = 'CGST GL A/c is required when CGST applies';
  if (form.sgstPct > 0 && !form.sgstGl.trim()) e.sgstGl = 'SGST GL A/c is required when SGST applies';
  if (form.igstPct > 0 && !form.igstGl.trim()) e.igstGl = 'IGST GL A/c is required when IGST applies';
  if (form.cessPct > 0 && !form.cessGl.trim()) e.cessGl = 'Cess GL A/c is required when cess applies';

  return e;
}

/** Distinct GL accounts already in use — the suggestion list for the GL fields. */
export function glAccountSuggestions(hsn: Hsn[]): string[] {
  const seen = new Set<string>();
  for (const h of hsn) {
    for (const v of [h.glAccount, h.cgstGl, h.sgstGl, h.igstGl, h.cessGl]) {
      const t = v?.trim();
      if (t) seen.add(t);
    }
  }
  return [...seen].sort();
}
