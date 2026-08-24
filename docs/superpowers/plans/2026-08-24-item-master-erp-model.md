# Item Master: ERP Master-Data Model — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the flat Item Master with three linked masters — Item Group (category → family), Item Code (per released size), and Decodification (the configurable option menu) — seeded from the client's real workbook, and wire item-code selection on a quotation/SO line to auto-load its master.

**Architecture:** Additive-then-swap. Tasks 1–4 add types, seed data and pure library functions without touching anything that renders, so the app keeps compiling. Task 5 swaps the catalogue in one atomic change. Tasks 6–9 build the two new master pages, rework Item Master, and integrate the line editor.

**Tech Stack:** React 18, TypeScript 5.6, Vite 5, Tailwind 3, react-router-dom 6. State is `useState` over seed arrays in `src/context/AppContext.tsx`. Package manager: **pnpm**.

**Spec:** `docs/superpowers/specs/2026-08-24-item-master-erp-model-design.md` — read it before starting. The plan argues from the spec; both travel together.

## Global Constraints

- **No test framework.** This project has none, and none is being added. Every task verifies with `pnpm lint` (which is `tsc --noEmit`) plus the explicit manual steps given in that task. Do not add vitest, jest, or any test dependency.
- **No `any` types.** User standing rule. Use `unknown` + narrowing where a type is genuinely open.
- **Use `pnpm`**, never `npm` or `yarn`.
- **Comments sparingly** — only to explain non-obvious logic, matching the density of the surrounding file.
- **Commit messages must not contain Claude attribution** of any kind.
- The importer is written in **Python 3 with `openpyxl`** (already available on this machine). This deliberately avoids adding a JS xlsx dependency to the project for a throwaway script.
- Source workbook lives at `/Users/deepanshu/Downloads/Product List (6).xlsx`. It is **read-only input** — never modify it.
- Item codes are **system-generated and immutable**. No UI may ever offer a free-text item-code input.

---

## File Structure

**Create:**

| Path | Responsibility |
|---|---|
| `scripts/import_product_list.py` | Throwaway: parse the 31-sheet workbook → TypeScript seed files. Prints a count summary used for verification. |
| `src/data/itemCategories.ts` | 7 categories (generated) |
| `src/data/itemGroups.ts` | 34 groups (generated) |
| `src/data/decodificationMasters.ts` | 31 masters, ~2,400 rows (generated, large) |
| `src/data/itemCodes.ts` | Released sizes per family (generated) |
| `src/lib/itemCoding.ts` | Item-code sequence generation, model-no composition, invariant helpers |
| `src/lib/decodification.ts` | Default application, line-decodification init, `ItemTechnical` projection |
| `src/pages/master/ItemGroupMaster.tsx` | Item Group Master CRUD page |
| `src/pages/master/DecodificationMaster.tsx` | Decodification Master viewer/editor page |
| `src/components/ui/DecodificationPanel.tsx` | The option menu rendered on a quotation/SO line |

**Modify:**

| Path | Change |
|---|---|
| `src/types/index.ts` | New master types; `Item` → `ItemCode`; drop `category`/`technicalSpecs`; 2 new `ModuleKey`s |
| `src/data/masters.ts` | Remove the 25-item `ITEMS` array |
| `src/data/quotations.ts:46-47` | Build lines from `ITEM_CODES` |
| `src/data/salesOrders.ts` | Remap 8 hardcoded `itm-NN` references |
| `src/lib/labels.ts:196` | Delete `ITEM_CATEGORIES` |
| `src/lib/technicalSpecs.ts` | Narrow to the unmatched-line fallback only |
| `src/lib/featurePermissions.ts:59` | Add 2 master sections |
| `src/lib/requirementExtraction.ts:233` | `matchItem` searches `ITEM_CODES` |
| `src/context/AppContext.tsx` | New state arrays + upsert callbacks |
| `src/layout/nav.ts` | 2 nav entries + 2 route-permission entries |
| `src/App.tsx` | 2 new routes |
| `src/pages/master/ItemMaster.tsx` | Group-first creation, generated code, size field |
| `src/components/ui/ItemLineEditor.tsx:44` | Auto-load the master on item-code selection |

---

## Task 1: Types

**Files:**
- Modify: `src/types/index.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `ItemCategory`, `ItemGroup`, `DecodificationMaster`, `SpecBlock`, `SpecRow`, `SpecOption`, `SpecValue`, `LineDecodification`, `ItemCode`. Later tasks import all of these from `@/types`.

This task is purely additive — `Item` stays untouched so everything still compiles. Task 5 removes it.

- [ ] **Step 1: Add the master types**

Insert immediately **above** `export interface Item {` (currently line 113) in `src/types/index.ts`:

```ts
// ---------- Item master data model ----------
// Three linked masters. ItemGroup is the product family and owns the code
// series; DecodificationMaster is the menu of configurable options shared by
// every size in that family; ItemCode is one released, sellable size.

export interface ItemCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface ItemGroup {
  id: string;
  categoryId: string;
  name: string;
  prefix: string;       // 'VTFM' — item-code series, unique across groups
  modelPrefix: string;  // 'FMIPL-VTFM-' — head of the decodification number
  nextSequence: number;
  decodificationMasterId: string | null; // null = master not yet authored
  description?: string;
  active: boolean;
}

export interface SpecOption {
  code: string;          // 'FT2', 'PC1', 'FLP(AT)'
  label: string;         // 'SS 316'
  isDefault: boolean;
  requiresText?: boolean; // 'Custom (Mention)' — user must supply free text
  note?: string;          // imported prose caveat, display-only
  priceDelta?: number;    // unset on import
}

export type SpecRow =
  | { kind: 'section'; id: string; label: string }
  | {
      kind: 'field';
      id: string;
      key: string;
      label: string;
      control: 'text' | 'boolean';
      defaultValue?: string;
      note?: string;
    }
  | {
      kind: 'select';
      id: string;
      key: string;
      label: string;
      codePosition?: number;
      options: SpecOption[];
      note?: string;
    }
  | { kind: 'addons'; id: string; label: string; options: SpecOption[] };

export interface SpecBlock {
  id: string;
  name: string;   // 'Orifice Plate' | 'ORF Flange Assembly'
  rows: SpecRow[];
}

export interface DecodificationMaster {
  id: string;
  itemGroupId: string;
  name: string;
  version: number;
  blocks: SpecBlock[];
  active: boolean;
}

export interface ItemCode {
  id: string;
  itemGroupId: string;
  decodificationMasterId: string;
  code: string;   // 'VTFM-0014' — system-generated, immutable
  size: string;   // 'DN50'
  name: string;
  hsnCode: string;
  unit: string;
  unitPrice: number;
  active: boolean;
}

// What a quotation/SO line stores. Definitions live in the master; the line
// keeps only selections plus the version they were made against.
export interface SpecValue {
  optionCode?: string;
  text?: string;
}

export interface LineDecodification {
  masterId: string;
  masterVersion: number;
  values: Record<string, SpecValue>;
  addOns: string[];        // selected SpecOption.code values
  composedModelNo: string;
}
```

- [ ] **Step 2: Add the two permission modules**

In the same file, extend `ModuleKey` (line 26). Replace:

```ts
  | 'item_master'
```

with:

```ts
  | 'item_master'
  | 'item_group_master'
  | 'decodification_master'
```

- [ ] **Step 3: Attach the line block to `LineItem`**

In `export interface LineItem` (line 204), after the `schedule?: DeliveryScheduleRow[];` line, add:

```ts
  // Selections made against the item code's decodification master, plus the
  // master version they were made against. Absent on free-text lines.
  decodification?: LineDecodification;
```

- [ ] **Step 4: Verify it compiles**

```bash
pnpm lint
```

Expected: exit 0, no errors. `ModuleKey` gained two members but `PermissionMatrix` is `Record<ModuleKey, …>` built from role seed data — if `tsc` reports missing keys in `src/data/roles.ts`, that is expected and fixed in Task 6/7. If it errors here, add `item_group_master` and `decodification_master` with all-`false` actions to every role's matrix in `src/data/roles.ts` now.

- [ ] **Step 5: Commit**

```bash
git add src/types/index.ts src/data/roles.ts
git commit -m "feat(types): add item group, decodification and item code types"
```

---

## Task 2: Workbook importer and seed data

**Files:**
- Create: `scripts/import_product_list.py`
- Create: `src/data/itemCategories.ts`, `src/data/itemGroups.ts`, `src/data/decodificationMasters.ts`, `src/data/itemCodes.ts` (all generated by the script)

**Interfaces:**
- Consumes: types from Task 1
- Produces: `ITEM_CATEGORIES_SEED`, `ITEM_GROUPS`, `DECODIFICATION_MASTERS`, `ITEM_CODES` — consumed by Task 5's context wiring.

**Workbook layout** (verified): first block at columns **B–E** = `index | label | value | flag`. The `Orifice plate with assembly` sheet carries a **second block at G–J**. Row 2 is the sheet title; data starts at row 4.

- [ ] **Step 1: Write the importer**

Create `scripts/import_product_list.py`:

```python
#!/usr/bin/env python3
"""Parse the client Product List workbook into TypeScript seed data.

Throwaway one-off. Reads /Users/deepanshu/Downloads/Product List (6).xlsx and
writes four files under src/data/. Prints a count summary for verification.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

import openpyxl

WORKBOOK = Path("/Users/deepanshu/Downloads/Product List (6).xlsx")
OUT = Path(__file__).resolve().parent.parent / "src" / "data"

# Sheet names carry typos; map the index label to the actual sheet.
SHEET_ALIASES = {
    "Ultrasonic flwometer - Clamp on type": "Ultrasonic flwometer Clamp on",
    "Ultrasonic flwometer - Portable type": "Ultrasonic flwometer Portable",
    "Ultrasonic flwometer - Insertion type": "Ultrasonic flwometer Insertion",
    "Orifice plate with flange assembly": "Orifice plate with assembly",
    "Side mounted magnetic level indicator": "Side magnetic level indicator",
    "Top mounted magnetic level indicator": "Top magnetic level indicator",
    "Float & board level inidcator": "Float & board level inidcator",
    "Differential pressure transmitter": "DPT",
}

# Prefixes. Only EMFM and RLT are authored in the workbook; the rest are
# derived and flagged for client confirmation (see spec section 9).
PREFIXES = {
    "Electromagnetic flowmeter": "EMFM", "Vortex flowmeter": "VTFM",
    "Digital oval gear flow meter": "DOGM", "Turbine flowmeter": "TBFM",
    "Ultrasonic flwometer - Clamp on type": "USFC",
    "Ultrasonic flwometer - Portable type": "USFP",
    "Ultrasonic flwometer - Insertion type": "USFI",
    "Open Channel flowmeter": "OCFM",
    "Orifice plate with flange assembly": "ORFS",
    "Glass tube rotameter": "GTRM", "Metal tube rotameter": "MTRM",
    "Acrylic body rotameter": "ABRM", "By-pass glass tube rotameter": "BGRM",
    "Tiny glass tube rotameter": "TGRM", "By-pass metal tube rotameter": "BMRM",
    "Tubular level indicator": "TBLI",
    "Side mounted magnetic level indicator": "SMLI",
    "Top mounted magnetic level indicator": "TMLI",
    "Reflex level gauge": "RXLG", "Transparent level gauge": "TPLG",
    "Float & board level inidcator": "FBLI",
    "Displacer type level switch": "DPLS", "Top mounted level switch": "TMLS",
    "Side mounted level switch": "SMLS", "Cable float switch": "CFLS",
    "Conductivity level switch": "CDLS",
    "Ultrasonic level transmitter": "ULT", "Radar level transmitter": "RLT",
    "Hydrostatic level transmitter": "HLT",
    "Differential pressure transmitter": "DPT",
    "Smart pressure transmitter": "SPT",
    "Miniature pressure transmitter": "MPT",
    "Double window side glass": "DWSG", "Full view side glass": "FVSG",
}

# The workbook has no sizes. Seed plausible released sizes per category so the
# Item Code Master is populated for the prototype.
SIZES_BY_CATEGORY = {
    "Flow Meters": ["DN25", "DN50", "DN80", "DN100"],
    "Rotameters": ["DN15", "DN25", "DN50"],
    "Level indicator": ["500 mm", "1000 mm", "1500 mm"],
    "Switches": ["1/2\" NPT", "3/4\" NPT", "1\" NPT"],
    "Level transmitter": ["0-5 m", "0-10 m", "0-20 m"],
    "Pressure transmitter": ["0-6 bar", "0-16 bar", "0-40 bar"],
    "Sight glass": ["DN25", "DN50", "DN80"],
}

HSN_BY_CATEGORY = {
    "Flow Meters": "9026", "Rotameters": "9026", "Level indicator": "9026",
    "Switches": "9026", "Level transmitter": "9026",
    "Pressure transmitter": "9026", "Sight glass": "7020",
}

BASE_PRICE = {
    "Flow Meters": 58200, "Rotameters": 18400, "Level indicator": 22600,
    "Switches": 9800, "Level transmitter": 96500,
    "Pressure transmitter": 12400, "Sight glass": 7600,
}

CUSTOM_RE = re.compile(r"^(cu|cust\.?|custom(is|iz)?ed?)$", re.I)
DEFAULT_RE = re.compile(r"\s*[-:]\s*Default\b[^,;]*", re.I)
NOTE_RE = re.compile(
    r"\((?:[^()]|\([^()]*\))*\)|"
    r"\b(?:only\s+applicable|upto|above|in\s+case|same\s+as|required\s+in|"
    r"after\s+receipt|not\s+above)\b[^|]*",
    re.I,
)


def clean(v):
    if v is None:
        return ""
    s = unicodedata.normalize("NFKC", str(v)).replace("’", "'")
    return re.sub(r"\s+", " ", s).strip()


def canon_code(code):
    """'EL 2' -> 'EL2', 'CE 3' -> 'CE3'. Preserves bracketed forms."""
    return re.sub(r"\s+", "", code)


def norm_sheet(s):
    """Sheet names carry stray whitespace ('Ultrasonic level transmitter   ')."""
    return re.sub(r"\s+", " ", s).strip().lower()


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def is_header(label, value):
    return bool(label) and label == label.upper() and not value and len(label) > 3


def is_code_token(label):
    return bool(label) and len(label) <= 10 and bool(
        re.match(r"^[A-Za-z][A-Za-z0-9 ()/.\-]{0,9}$", label)
    ) and not label.endswith(".")


def read_rows(ws, off):
    """Yield (label, value) for one column block. off=1 -> B..E, off=6 -> G..J."""
    for row in ws.iter_rows(min_row=3, max_row=ws.max_row, max_col=ws.max_column):
        cells = [clean(c.value) for c in row]
        if len(cells) < off + 4:
            continue
        label, value = cells[off + 1], cells[off + 2]
        if label or value:
            yield label, value


def parse_block(ws, off, block_name):
    """Turn one column block into (SpecRow dicts, authored model prefix)."""
    raw = list(read_rows(ws, off))
    rows, pending, code_pos = [], None, 0
    model_prefix = ""

    def flush():
        nonlocal pending
        if pending:
            rows.append(pending)
            pending = None

    for i, (label, value) in enumerate(raw):
        if label.upper() == "MODEL NO.":
            if value:
                model_prefix = value
            continue

        if is_header(label, value):
            flush()
            nxt = raw[i + 1] if i + 1 < len(raw) else ("", "")
            following_is_option = is_code_token(nxt[0]) and bool(nxt[1])
            if "ACCESSOR" in label:
                pending = {"kind": "addons", "id": "", "label": label, "options": []}
            elif following_is_option:
                code_pos += 1
                pending = {
                    "kind": "select", "id": "", "key": slug(label), "label": label,
                    "codePosition": code_pos, "options": [],
                }
            else:
                rows.append({"kind": "section", "id": "", "label": label})
            continue

        # An option row belongs to the open select/addons block.
        if pending is not None and is_code_token(label) and value:
            lbl = DEFAULT_RE.sub("", value).strip(" -:")
            note_m = NOTE_RE.search(value)
            note = clean(note_m.group(0)).strip("()") if note_m else ""
            if note:
                lbl = clean(NOTE_RE.sub("", lbl)).strip(" -:")
            opt = {
                "code": canon_code(label),
                "label": lbl or value,
                "isDefault": bool(re.search(r"\bDefault\b", value, re.I)),
            }
            if CUSTOM_RE.match(label) or re.search(r"\bmention\b", value, re.I):
                opt["requiresText"] = True
                opt["label"] = "Custom"
                note = ""  # '(Mention)' says nothing once requiresText is set
            if note:
                opt["note"] = note
            pending["options"].append(opt)
            continue

        flush()
        if not label:
            continue
        control = "boolean" if value.lower().replace(" ", "") in ("yes/no",) else "text"
        row = {
            "kind": "field", "id": "", "key": slug(label), "label": label,
            "control": control,
        }
        if control == "text" and value:
            row["defaultValue"] = value
        rows.append(row)

    flush()
    # Drop select rows that ended up with no options.
    rows = [r for r in rows if r["kind"] not in ("select", "addons") or r["options"]]
    for n, r in enumerate(rows):
        r["id"] = f"{block_name}-r{n:03d}"
    return rows, model_prefix


def ts(obj):
    """JSON is valid TS object-literal syntax for our shapes."""
    return json.dumps(obj, indent=2, ensure_ascii=False)


def main():
    if not WORKBOOK.exists():
        sys.exit(f"workbook not found: {WORKBOOK}")
    wb = openpyxl.load_workbook(WORKBOOK, data_only=True)
    sheet_by_norm = {norm_sheet(n): n for n in wb.sheetnames}

    # --- categories and families from Sheet1 (col B merged, col C family) ---
    idx = wb["Sheet1"]
    categories, families, current = [], [], None
    for row in idx.iter_rows(min_row=2, max_row=idx.max_row, max_col=3):
        cat, fam = clean(row[1].value), clean(row[2].value)
        if cat:
            current = cat
            if current == "Switche":
                current = "Switches"
            categories.append(current)
        if fam and current:
            families.append((current, fam))

    cat_ids = {}
    cat_out = []
    for n, name in enumerate(dict.fromkeys(categories)):
        cid = f"icat-{slug(name)}"
        cat_ids[name] = cid
        cat_out.append({"id": cid, "name": name, "sortOrder": n})

    groups, masters, codes = [], [], []
    seq_counter = 0

    for cat_name, fam in families:
        gid = f"igrp-{slug(fam)}"
        sheet_name = SHEET_ALIASES.get(fam, fam)
        ws = None
        for cand in (sheet_name, fam):
            actual = sheet_by_norm.get(norm_sheet(cand))
            if actual:
                ws = wb[actual]
                break

        master_id = None
        authored = ""
        if ws is not None:
            blocks = []
            if ws.title.strip() == "Orifice plate with assembly":
                for off, bname in ((1, "Orifice Plate"), (6, "ORF Flange Assembly")):
                    rws, mp = parse_block(ws, off, f"{slug(fam)}-{slug(bname)}")
                    authored = authored or mp
                    blocks.append({"id": f"blk-{slug(fam)}-{slug(bname)}",
                                   "name": bname, "rows": rws})
            else:
                rws, authored = parse_block(ws, 1, slug(fam))
                blocks.append({"id": f"blk-{slug(fam)}", "name": fam, "rows": rws})

            master_id = f"idec-{slug(fam)}"
            masters.append({
                "id": master_id, "itemGroupId": gid,
                "name": f"{fam} — Datasheet", "version": 1,
                "blocks": blocks, "active": True,
            })

        abbr = PREFIXES.get(fam, "".join(w[0] for w in fam.split())[:4].upper())
        sizes = SIZES_BY_CATEGORY.get(cat_name, ["Standard"]) if master_id else []

        groups.append({
            "id": gid, "categoryId": cat_ids[cat_name], "name": fam,
            "prefix": abbr,
            "modelPrefix": authored or f"FMIPL-{abbr}-",
            "nextSequence": len(sizes) + 1,
            "decodificationMasterId": master_id,
            "active": True,
        })

        for n, size in enumerate(sizes, start=1):
            seq_counter += 1
            codes.append({
                "id": f"itc-{slug(fam)}-{n}",
                "itemGroupId": gid, "decodificationMasterId": master_id,
                "code": f"{abbr}-{n:04d}", "size": size,
                "name": f"{fam} {size}",
                "hsnCode": HSN_BY_CATEGORY.get(cat_name, "9026"),
                "unit": "Nos",
                "unitPrice": BASE_PRICE.get(cat_name, 20000) + n * 4300,
                "active": True,
            })

    OUT.mkdir(parents=True, exist_ok=True)
    hdr = "// GENERATED by scripts/import_product_list.py — do not edit by hand.\n"
    (OUT / "itemCategories.ts").write_text(
        hdr + "import type { ItemCategory } from '@/types';\n\n"
        f"export const ITEM_CATEGORIES_SEED: ItemCategory[] = {ts(cat_out)};\n")
    (OUT / "itemGroups.ts").write_text(
        hdr + "import type { ItemGroup } from '@/types';\n\n"
        f"export const ITEM_GROUPS: ItemGroup[] = {ts(groups)};\n")
    (OUT / "decodificationMasters.ts").write_text(
        hdr + "import type { DecodificationMaster } from '@/types';\n\n"
        f"export const DECODIFICATION_MASTERS: DecodificationMaster[] = {ts(masters)};\n")
    (OUT / "itemCodes.ts").write_text(
        hdr + "import type { ItemCode } from '@/types';\n\n"
        f"export const ITEM_CODES: ItemCode[] = {ts(codes)};\n")

    n_opt = sum(len(r["options"]) for m in masters for b in m["blocks"]
                for r in b["rows"] if r["kind"] in ("select", "addons"))
    n_req = sum(1 for m in masters for b in m["blocks"] for r in b["rows"]
                if r["kind"] in ("select", "addons")
                for o in r["options"] if o.get("requiresText"))
    print("=== import summary ===")
    print(f"categories            : {len(cat_out)}   (expect 7)")
    print(f"groups                : {len(groups)}    (expect 34)")
    print(f"masters authored      : {len(masters)}   (expect 31)")
    print(f"groups w/o master     : {sum(1 for g in groups if not g['decodificationMasterId'])}   (expect 3)")
    print(f"item codes seeded     : {len(codes)}")
    print(f"options total         : {n_opt}")
    print(f"custom(mention) opts  : {n_req}")
    print(f"defaults marked       : {sum(1 for m in masters for b in m['blocks'] for r in b['rows'] if r['kind'] in ('select','addons') for o in r['options'] if o['isDefault'])}")


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Run the importer**

```bash
cd /Users/deepanshu/Developer/heizen/RFQ-to-PO-Platform-Prototype
python3 scripts/import_product_list.py
```

This script was executed against the real workbook while writing this plan. The exact expected output is:

```
=== import summary ===
categories            : 7   (expect 7)
groups                : 34    (expect 34)
masters authored      : 31   (expect 31)
groups w/o master     : 3   (expect 3)
item codes seeded     : 102
options total         : 1236
custom(mention) opts  : 202
defaults marked       : 273
```

The first four lines are hard gates — if any differs, stop and fix the importer before continuing. The last four may drift slightly if the parser is adjusted; they are recorded so a reviewer can tell a deliberate change from an accidental regression.

Note `options total` (1,236) exceeds the spec §2 figure of 1,189, and `defaults marked` (273) is below its 294. Both are expected: the spec's counts came from a looser exploratory scan that classified rows by regex alone, whereas the importer applies the §4.1 header-disambiguation rules. The importer's numbers are the accurate ones.

Sheet names carry stray whitespace and abbreviations — `'Ultrasonic level transmitter   '` has three trailing spaces, and `Differential pressure transmitter` is sheeted as `'DPT '`. `norm_sheet` and `SHEET_ALIASES` handle both. If `masters authored` comes back as 29, a new alias is missing.

- [ ] **Step 3: Verify the generated TypeScript compiles**

```bash
pnpm lint
```

Expected: exit 0. The generated files are not yet imported anywhere, but `tsc` still typechecks them, which proves every emitted object matches the Task 1 types. If it reports a `SpecRow` mismatch, the parser emitted a malformed row — fix `parse_block` and re-run Step 2.

- [ ] **Step 4: Spot-check one known family**

```bash
grep -c '"kind": "select"' src/data/decodificationMasters.ts
node -e "const s=require('fs').readFileSync('src/data/decodificationMasters.ts','utf8');const i=s.indexOf('Electromagnetic');console.log(s.slice(i,i+400))"
```

Expected: the Electromagnetic flowmeter master exists and its first options include codes `TS1`/`TS2` with `SS 304` marked `isDefault: true`.

- [ ] **Step 5: Commit**

```bash
git add scripts/import_product_list.py src/data/itemCategories.ts src/data/itemGroups.ts src/data/decodificationMasters.ts src/data/itemCodes.ts
git commit -m "feat(data): import client product list into three-master seed data"
```

---

## Task 3: Item coding library

**Files:**
- Create: `src/lib/itemCoding.ts`

**Interfaces:**
- Consumes: `ItemGroup`, `ItemCode`, `DecodificationMaster`, `SpecValue` from `@/types`
- Produces:
  - `formatItemCode(prefix: string, sequence: number): string`
  - `nextItemCode(group: ItemGroup): string`
  - `composeModelNo(group: ItemGroup, master: DecodificationMaster, values: Record<string, SpecValue>, addOns: string[]): string`
  - `canReleaseItemCode(group: ItemGroup, masters: DecodificationMaster[]): { ok: boolean; reason?: string }`
  - `isSizeTaken(groupId: string, size: string, codes: ItemCode[], ignoreId?: string): boolean`
  - `isPrefixTaken(prefix: string, groups: ItemGroup[], ignoreId?: string): boolean`
  - `groupHasItemCodes(groupId: string, codes: ItemCode[]): boolean`

- [ ] **Step 1: Write the module**

Create `src/lib/itemCoding.ts`:

```ts
import type { DecodificationMaster, ItemCode, ItemGroup, SpecValue } from '@/types';

/** 'VTFM' + 14 -> 'VTFM-0014'. Zero-padded to 4 (invariant R3). */
export function formatItemCode(prefix: string, sequence: number): string {
  return `${prefix}-${String(sequence).padStart(4, '0')}`;
}

export function nextItemCode(group: ItemGroup): string {
  return formatItemCode(group.prefix, group.nextSequence);
}

/**
 * The decodification number: the group's model prefix followed by the code of
 * every selected option that carries a codePosition, in position order, then
 * the selected add-on codes. Rows without a codePosition are datasheet-only.
 */
export function composeModelNo(
  group: ItemGroup,
  master: DecodificationMaster,
  values: Record<string, SpecValue>,
  addOns: string[]
): string {
  const segments: { pos: number; code: string }[] = [];
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind !== 'select' || row.codePosition === undefined) continue;
      const code = values[row.key]?.optionCode;
      if (code) segments.push({ pos: row.codePosition, code });
    }
  }
  segments.sort((a, b) => a.pos - b.pos);
  const head = group.modelPrefix.replace(/-+$/, '');
  const parts = [...segments.map((s) => s.code), ...addOns];
  return parts.length ? `${head}-${parts.join('-')}` : head;
}

/** Invariant R2: no item code without an active master on its group. */
export function canReleaseItemCode(
  group: ItemGroup,
  masters: DecodificationMaster[]
): { ok: boolean; reason?: string } {
  if (!group.active) return { ok: false, reason: 'Item group is inactive.' };
  if (!group.decodificationMasterId)
    return { ok: false, reason: 'This group has no decodification master yet.' };
  const master = masters.find((m) => m.id === group.decodificationMasterId);
  if (!master) return { ok: false, reason: 'Linked decodification master not found.' };
  if (!master.active) return { ok: false, reason: 'Decodification master is inactive.' };
  return { ok: true };
}

/** Invariant R5: one item code per released size within a group. */
export function isSizeTaken(
  groupId: string,
  size: string,
  codes: ItemCode[],
  ignoreId?: string
): boolean {
  const s = size.trim().toLowerCase();
  return codes.some(
    (c) => c.itemGroupId === groupId && c.id !== ignoreId && c.size.trim().toLowerCase() === s
  );
}

/** Invariant R1: prefixes are unique across groups. */
export function isPrefixTaken(prefix: string, groups: ItemGroup[], ignoreId?: string): boolean {
  const p = prefix.trim().toLowerCase();
  return groups.some((g) => g.id !== ignoreId && g.prefix.trim().toLowerCase() === p);
}

/** Invariant R1: a prefix is frozen once the series has been used. */
export function groupHasItemCodes(groupId: string, codes: ItemCode[]): boolean {
  return codes.some((c) => c.itemGroupId === groupId);
}
```

- [ ] **Step 2: Verify it compiles**

```bash
pnpm lint
```

Expected: exit 0.

- [ ] **Step 3: Verify composition behaviour against real seed data**

Because there is no test framework, verify with a throwaway script that exercises the real imported master:

```bash
cat > /tmp/check-coding.mjs <<'EOF'
import { readFileSync } from 'node:fs';
const grab = (f, name) => {
  const src = readFileSync(f, 'utf8');
  return JSON.parse(src.slice(src.indexOf('= ') + 2, src.lastIndexOf(';')));
};
const groups = grab('src/data/itemGroups.ts');
const masters = grab('src/data/decodificationMasters.ts');
const g = groups.find((x) => x.name.startsWith('Electromagnetic'));
const m = masters.find((x) => x.itemGroupId === g.id);
const values = {};
for (const b of m.blocks)
  for (const r of b.rows)
    if (r.kind === 'select') {
      const d = r.options.find((o) => o.isDefault);
      if (d) values[r.key] = { optionCode: d.code };
    }
const segs = [];
for (const b of m.blocks)
  for (const r of b.rows)
    if (r.kind === 'select' && r.codePosition !== undefined && values[r.key])
      segs.push({ pos: r.codePosition, code: values[r.key].optionCode });
segs.sort((a, b) => a.pos - b.pos);
console.log('modelPrefix :', g.modelPrefix);
console.log('selects     :', segs.length);
console.log('composed    :', g.modelPrefix.replace(/-+$/, '') + '-' + segs.map(s => s.code).join('-'));
EOF
node /tmp/check-coding.mjs
```

Expected: `modelPrefix` prints `FMIPL-EMFM-` (the one prefix the client authored), `selects` prints a number in the high teens, and `composed` prints a dash-joined code beginning `FMIPL-EMFM-TS1-`. If `modelPrefix` is not `FMIPL-EMFM-`, the importer failed to read the `MODEL NO.` row — fix Task 2 before continuing.

- [ ] **Step 4: Commit**

```bash
rm -f /tmp/check-coding.mjs
git add src/lib/itemCoding.ts
git commit -m "feat(lib): add item code generation and model number composition"
```

---

## Task 4: Decodification resolution library

**Files:**
- Create: `src/lib/decodification.ts`

**Interfaces:**
- Consumes: `composeModelNo` from `@/lib/itemCoding`; types from `@/types`
- Produces:
  - `applyDefaults(master: DecodificationMaster): Record<string, SpecValue>`
  - `defaultAddOns(master: DecodificationMaster): string[]`
  - `initLineDecodification(group: ItemGroup, master: DecodificationMaster): LineDecodification`
  - `recompose(group, master, line: LineDecodification): LineDecodification`
  - `masterForItemCode(code: ItemCode, masters: DecodificationMaster[]): DecodificationMaster | null`
  - `isStale(line: LineDecodification, master: DecodificationMaster): boolean`
  - `toItemTechnical(master: DecodificationMaster, line: LineDecodification): ItemTechnical`

- [ ] **Step 1: Write the module**

Create `src/lib/decodification.ts`:

```ts
import { composeModelNo } from '@/lib/itemCoding';
import type {
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  ItemTechnical,
  LineDecodification,
  SoKeyValue,
  SpecValue,
} from '@/types';

/** Every select's default option and every field's default value. */
export function applyDefaults(master: DecodificationMaster): Record<string, SpecValue> {
  const values: Record<string, SpecValue> = {};
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind === 'select') {
        const def = row.options.find((o) => o.isDefault);
        if (def) values[row.key] = { optionCode: def.code };
      } else if (row.kind === 'field' && row.defaultValue) {
        values[row.key] = { text: row.defaultValue };
      }
    }
  }
  return values;
}

export function defaultAddOns(master: DecodificationMaster): string[] {
  const codes: string[] = [];
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind !== 'addons') continue;
      for (const opt of row.options) if (opt.isDefault) codes.push(opt.code);
    }
  }
  return codes;
}

export function initLineDecodification(
  group: ItemGroup,
  master: DecodificationMaster
): LineDecodification {
  const values = applyDefaults(master);
  const addOns = defaultAddOns(master);
  return {
    masterId: master.id,
    masterVersion: master.version,
    values,
    addOns,
    composedModelNo: composeModelNo(group, master, values, addOns),
  };
}

/** Rebuild the model number after the user changes a selection. */
export function recompose(
  group: ItemGroup,
  master: DecodificationMaster,
  line: LineDecodification
): LineDecodification {
  return {
    ...line,
    composedModelNo: composeModelNo(group, master, line.values, line.addOns),
  };
}

export function masterForItemCode(
  code: ItemCode,
  masters: DecodificationMaster[]
): DecodificationMaster | null {
  return masters.find((m) => m.id === code.decodificationMasterId) ?? null;
}

/** Invariant R8: a line pinned to an older version needs an explicit refresh. */
export function isStale(line: LineDecodification, master: DecodificationMaster): boolean {
  return line.masterVersion < master.version;
}

/**
 * Project the line's selections onto the ItemTechnical block the Sales Order
 * document already renders. Only non-empty values are emitted so no blank rows
 * are printed.
 */
export function toItemTechnical(
  master: DecodificationMaster,
  line: LineDecodification
): ItemTechnical {
  const specs: SoKeyValue[] = [];
  const documents: SoKeyValue[] = [];
  const accessories: SoKeyValue[] = [];
  let seq = 0;
  const nextId = () => `dk-${(seq += 1)}`;

  for (const block of master.blocks) {
    let section = '';
    for (const row of block.rows) {
      if (row.kind === 'section') {
        section = row.label;
        continue;
      }
      if (row.kind === 'addons') {
        for (const opt of row.options) {
          if (line.addOns.includes(opt.code))
            accessories.push({ id: nextId(), label: opt.label, value: opt.code });
        }
        continue;
      }
      const value = line.values[row.key];
      if (!value) continue;
      const text =
        row.kind === 'select'
          ? row.options.find((o) => o.code === value.optionCode)?.label ?? value.text ?? ''
          : value.text ?? '';
      if (!text.trim()) continue;
      const target = section.toUpperCase().includes('DOCUMENT') ? documents : specs;
      target.push({ id: nextId(), label: row.label, value: text });
    }
  }

  return {
    decodificationNo: line.composedModelNo,
    modelNo: line.composedModelNo,
    specs,
    documents,
    accessories,
    otherDetails: [],
  };
}
```

- [ ] **Step 2: Verify it compiles**

```bash
pnpm lint
```

Expected: exit 0. If `tsc` complains that `ItemTechnical` has no `decodificationNo`, re-read `src/types/index.ts:236-262` — the field exists; the error means an import is wrong.

- [ ] **Step 3: Verify defaults resolve on real data**

```bash
cat > /tmp/check-defaults.mjs <<'EOF'
import { readFileSync } from 'node:fs';
const grab = (f) => { const s = readFileSync(f,'utf8'); return JSON.parse(s.slice(s.indexOf('= ')+2, s.lastIndexOf(';'))); };
const masters = grab('src/data/decodificationMasters.ts');
let noDefault = 0, selects = 0;
for (const m of masters)
  for (const b of m.blocks)
    for (const r of b.rows)
      if (r.kind === 'select') { selects++; if (!r.options.some(o=>o.isDefault)) noDefault++; }
console.log('select rows       :', selects);
console.log('without a default :', noDefault);
EOF
node /tmp/check-defaults.mjs
```

Expected: `select rows` in the high hundreds. `without a default` will be non-zero — the client did not mark a default on every field — which is fine and expected; those simply render unselected. Record the number in the commit message so a later reviewer knows it was observed, not missed.

- [ ] **Step 4: Commit**

```bash
rm -f /tmp/check-defaults.mjs
git add src/lib/decodification.ts
git commit -m "feat(lib): resolve decodification defaults and project to ItemTechnical"
```

---

## Task 5: Swap the catalogue

This is the atomic cut-over. `Item` becomes `ItemCode`, the 25 mock items disappear, and everything that referenced them moves to the new seed data. It is deliberately one task because a half-swapped catalogue does not compile.

**Files:**
- Modify: `src/types/index.ts` (remove `Item`)
- Modify: `src/data/masters.ts` (remove `ITEMS`)
- Modify: `src/data/quotations.ts:46-47`
- Modify: `src/data/salesOrders.ts` (8 references)
- Modify: `src/lib/labels.ts:196` (remove `ITEM_CATEGORIES`)
- Modify: `src/lib/technicalSpecs.ts`
- Modify: `src/lib/requirementExtraction.ts:233`
- Modify: `src/context/AppContext.tsx`
- Modify: `src/components/ui/ItemLineEditor.tsx` (type rename only)
- Modify: `src/pages/master/ItemMaster.tsx` (minimum to compile; full rework is Task 8)

**Interfaces:**
- Consumes: `ITEM_CODES`, `ITEM_GROUPS`, `DECODIFICATION_MASTERS`, `ITEM_CATEGORIES_SEED` from Task 2
- Produces: `AppState.itemCodes`, `.itemGroups`, `.itemCategories`, `.decodificationMasters`, and `upsertItemCode`, `upsertItemGroup`, `upsertDecodificationMaster`, `releaseItemCode`

- [ ] **Step 1: Delete the old `Item` type**

In `src/types/index.ts`, delete the whole `export interface Item { … }` block (lines 113–123) and the `TechnicalSpecs` interface above it (lines ~99–111). `ItemCode` from Task 1 replaces it.

- [ ] **Step 2: Rename every `Item` reference to `ItemCode`**

```bash
grep -rln "\bItem\b" src --include="*.ts" --include="*.tsx"
```

In each hit, change `import type { Item } from '@/types'` → `ItemCode`, and every `Item` type annotation → `ItemCode`. Affected files are `src/lib/technicalSpecs.ts`, `src/components/ui/ItemLineEditor.tsx`, `src/pages/master/ItemMaster.tsx`, `src/context/AppContext.tsx`, `src/lib/requirementExtraction.ts`. Do **not** rename `LineItem`, `ItemTechnical`, or `ItemLineEditor`.

- [ ] **Step 3: Remove the old seed array**

In `src/data/masters.ts`, delete the entire `export const ITEMS: Item[] = [ … ]` array (lines ~18–44) and its now-unused `Item` import. Leave `HSN`, `PARTIES`, and `TERMS` untouched.

- [ ] **Step 4: Point quotations at the new catalogue**

In `src/data/quotations.ts`, replace the `ITEMS` import with:

```ts
import { ITEM_CODES } from '@/data/itemCodes';
```

and replace every `ITEMS` usage with `ITEM_CODES`. Lines 46–47 already read `item.code` / `item.name`, which `ItemCode` still provides, so no other change is needed there.

- [ ] **Step 5: Remap the 8 sales-order references**

In `src/data/salesOrders.ts`, replace each `itemId: 'itm-NN'` and its sibling `itemCode` with a real seeded code. Use this mapping so the seeded orders still read plausibly:

| Was | Becomes `itemId` | `itemCode` |
|---|---|---|
| `itm-01` | `itc-electromagnetic-flowmeter-1` | `EMFM-0001` |
| `itm-02` | `itc-electromagnetic-flowmeter-2` | `EMFM-0002` |
| `itm-03` | `itc-vortex-flowmeter-1` | `VTFM-0001` |
| `itm-04` | `itc-turbine-flowmeter-1` | `TBFM-0001` |
| `itm-05` | `itc-glass-tube-rotameter-1` | `GTRM-0001` |
| `itm-06` | `itc-metal-tube-rotameter-1` | `MTRM-0001` |
| `itm-08` | `itc-radar-level-transmitter-1` | `RLT-0001` |
| `itm-11` | `itc-smart-pressure-transmitter-1` | `SPT-0001` |

Confirm each id exists:

```bash
for id in electromagnetic-flowmeter-1 electromagnetic-flowmeter-2 vortex-flowmeter-1 turbine-flowmeter-1 glass-tube-rotameter-1 metal-tube-rotameter-1 radar-level-transmitter-1 smart-pressure-transmitter-1; do
  grep -q "\"itc-$id\"" src/data/itemCodes.ts && echo "ok  itc-$id" || echo "MISSING itc-$id"
done
```

Every line must print `ok`. If any is missing, read the actual ids out of `src/data/itemCodes.ts` and adjust — the slug depends on the family name in the workbook.

- [ ] **Step 6: Delete `ITEM_CATEGORIES`**

In `src/lib/labels.ts`, delete the `export const ITEM_CATEGORIES = [ … ]` block at line 196. Keep `UNITS`.

- [ ] **Step 7: Narrow `technicalSpecs.ts` to the unmatched-line fallback**

`synthTechnicalSpecs` and `CATEGORY_DEFAULTS` are keyed by the deleted `category` field. They now serve only email-extracted lines with no catalogue match. Change `synthTechnicalSpecs` to take a plain domain string instead of an `ItemCode`:

```ts
export function synthTechnicalSpecs(seed: {
  code: string;
  name: string;
  category: string;
}): TechnicalSpecs {
```

Keep the body as-is. Update `specsForLine` so it no longer reads `item.technicalSpecs` (that field is gone) and always synthesises from the line:

```ts
export function specsForLine(line: LineItem): TechnicalSpecs {
  return synthTechnicalSpecs({
    code: line.itemCode,
    name: line.description,
    category: 'Instrumentation',
  });
}
```

Update `defaultItemTechnical` to match its new single-argument `specsForLine`, and fix every caller `tsc` reports.

- [ ] **Step 8: Point `matchItem` at the new catalogue**

In `src/lib/requirementExtraction.ts`, replace the `ITEMS` import with `ITEM_CODES` and update `matchItem` (line 233) to search it. Then update line 489 — `match?.category` no longer exists:

```ts
const domain = domainOf(line.name, '');
```

`domainOf` already falls back to name-regex matching, which is the intended behaviour for unmatched lines per spec §3.

- [ ] **Step 9: Wire the new state into AppContext**

In `src/context/AppContext.tsx`:

Add imports:

```ts
import { ITEM_CATEGORIES_SEED } from '@/data/itemCategories';
import { ITEM_GROUPS } from '@/data/itemGroups';
import { DECODIFICATION_MASTERS } from '@/data/decodificationMasters';
import { ITEM_CODES } from '@/data/itemCodes';
```

In `interface AppState` (line 49), replace `items: Item[];` with:

```ts
  itemCategories: ItemCategory[];
  itemGroups: ItemGroup[];
  decodificationMasters: DecodificationMaster[];
  itemCodes: ItemCode[];
```

and replace `upsertItem: (i: Item) => void;` with:

```ts
  upsertItemGroup: (g: ItemGroup) => void;
  upsertDecodificationMaster: (m: DecodificationMaster) => void;
  upsertItemCode: (c: ItemCode) => void;
  releaseItemCode: (draft: Omit<ItemCode, 'id' | 'code'>) => ItemCode;
```

Replace the `items` state hook (line 131) with:

```ts
const [itemCategories] = useState<ItemCategory[]>(ITEM_CATEGORIES_SEED);
const [itemGroups, setItemGroups] = useState<ItemGroup[]>(ITEM_GROUPS);
const [decodificationMasters, setDecodificationMasters] =
  useState<DecodificationMaster[]>(DECODIFICATION_MASTERS);
const [itemCodes, setItemCodes] = useState<ItemCode[]>(ITEM_CODES);
```

Replace the `upsertItem` callback (line 242) with:

```ts
const upsertItemGroup = _useCallback((g: ItemGroup) => {
  setItemGroups((prev) =>
    prev.some((p) => p.id === g.id) ? prev.map((p) => (p.id === g.id ? g : p)) : [...prev, g]
  );
}, []);

const upsertDecodificationMaster = _useCallback((m: DecodificationMaster) => {
  setDecodificationMasters((prev) =>
    prev.some((p) => p.id === m.id)
      ? prev.map((p) => (p.id === m.id ? { ...m, version: p.version + 1 } : p))
      : [...prev, m]
  );
}, []);

const upsertItemCode = _useCallback((c: ItemCode) => {
  setItemCodes((prev) =>
    prev.some((p) => p.id === c.id) ? prev.map((p) => (p.id === c.id ? c : p)) : [...prev, c]
  );
}, []);

/** Invariant R3: the sequence is owned by the group and consumed exactly once. */
const releaseItemCode = _useCallback((draft: Omit<ItemCode, 'id' | 'code'>): ItemCode => {
  const group = itemGroups.find((g) => g.id === draft.itemGroupId);
  if (!group) throw new Error(`Unknown item group: ${draft.itemGroupId}`);
  const created: ItemCode = {
    ...draft,
    id: `itc-${group.prefix.toLowerCase()}-${group.nextSequence}`,
    code: formatItemCode(group.prefix, group.nextSequence),
  };
  setItemCodes((prev) => [...prev, created]);
  setItemGroups((prev) =>
    prev.map((g) => (g.id === group.id ? { ...g, nextSequence: g.nextSequence + 1 } : g))
  );
  return created;
}, [itemGroups]);
```

Import `formatItemCode` from `@/lib/itemCoding`. Add all four callbacks and all four state arrays to the `value: AppState` object (line 306), removing `items` and `upsertItem`.

- [ ] **Step 10: Make Item Master compile**

`src/pages/master/ItemMaster.tsx` still references `items`, `upsertItem`, `category`, and `ITEM_CATEGORIES`. Task 8 reworks it properly; for now make the minimum edits to compile: swap `items` → `itemCodes`, `upsertItem` → `upsertItemCode`, delete the category filter/column/form field, and replace the `emptyItem()` `category` line with `size: ''`. Add a `size` column to the table and a `size` field to the form.

- [ ] **Step 11: Verify**

```bash
pnpm lint
```

Expected: exit 0. Then:

```bash
pnpm dev
```

Open `/master/items` and confirm the table now lists instrument item codes (`EMFM-0001`, `VTFM-0001`, …) with sizes, and no `Category` column. Open a seeded sales order and confirm its lines render with the remapped codes and no blank descriptions.

- [ ] **Step 12: Commit**

```bash
git add -A src/
git commit -m "feat: replace flat item catalogue with generated item codes"
```

---

## Task 6: Item Group Master page

**Files:**
- Create: `src/pages/master/ItemGroupMaster.tsx`
- Modify: `src/lib/featurePermissions.ts:59`, `src/layout/nav.ts`, `src/App.tsx`, `src/data/roles.ts`

**Interfaces:**
- Consumes: `itemGroups`, `itemCategories`, `decodificationMasters`, `itemCodes`, `upsertItemGroup` from `useApp()`; `isPrefixTaken`, `groupHasItemCodes` from `@/lib/itemCoding`
- Produces: a route at `/master/item-groups` behind the `item_group_master` module

Mirror `src/pages/master/HsnMaster.tsx` for structure — same `PageHeader` + `card` + `FilterBar` + `DataTable` + `Modal` composition. The deltas below are what differs.

- [ ] **Step 1: Register the permission module**

In `src/lib/featurePermissions.ts`, inside the `masters` group's `sections` array (line 59), add above the existing `item_master` entry:

```ts
{ key: 'item_group_master', label: 'Item Group Master', actions: ['view', 'create', 'edit', 'delete', 'download'] },
```

In `src/data/roles.ts`, add `item_group_master` to every role's permission matrix — mirror whatever each role has for `item_master`.

- [ ] **Step 2: Register nav and route**

In `src/layout/nav.ts`: add `'item_group_master'` to the `module` array at line 52; add `{ label: 'Item Group Master', to: '/master/item-groups' }` above the Item Master child at line 54; and add `'/master/item-groups': 'item_group_master',` to the route-permission map at line 107.

In `src/App.tsx`, add the route alongside the other master routes, following the existing lazy/eager pattern in that file:

```tsx
<Route path="/master/item-groups" element={<ItemGroupMaster />} />
```

- [ ] **Step 3: Build the page**

Create `src/pages/master/ItemGroupMaster.tsx`. Columns:

```tsx
const columns: Column<ItemGroup>[] = [
  { key: 'prefix', header: 'Prefix', width: '92px', sticky: 'left',
    sortValue: (r) => r.prefix,
    render: (r) => <span className="font-medium text-surface-800">{r.prefix}</span> },
  { key: 'name', header: 'Product Family', truncate: true, title: (r) => r.name,
    sortValue: (r) => r.name, render: (r) => <span className="text-surface-700">{r.name}</span> },
  { key: 'category', header: 'Category', width: '150px',
    render: (r) => <span className="chip">{categoryById.get(r.categoryId)?.name ?? '—'}</span> },
  { key: 'master', header: 'Decodification Master', width: '190px', truncate: true,
    render: (r) =>
      r.decodificationMasterId
        ? <span className="text-surface-700">{masterById.get(r.decodificationMasterId)?.name ?? '—'}</span>
        : <StatusBadge tone="amber" label="Not authored" /> },
  { key: 'codes', header: 'Item Codes', width: '96px', align: 'right',
    sortValue: (r) => countByGroup.get(r.id) ?? 0,
    render: (r) => <span className="text-surface-600">{countByGroup.get(r.id) ?? 0}</span> },
  { key: 'next', header: 'Next Code', width: '110px',
    render: (r) => <span className="text-surface-500">{nextItemCode(r)}</span> },
  { key: 'status', header: 'Status', width: '104px',
    render: (r) => <StatusBadge tone={r.active ? 'green' : 'gray'} label={r.active ? 'Active' : 'Inactive'} /> },
];
```

Build the lookup maps with `useMemo`:

```tsx
const categoryById = useMemo(
  () => new Map(itemCategories.map((c) => [c.id, c])), [itemCategories]);
const masterById = useMemo(
  () => new Map(decodificationMasters.map((m) => [m.id, m])), [decodificationMasters]);
const countByGroup = useMemo(() => {
  const m = new Map<string, number>();
  for (const c of itemCodes) m.set(c.itemGroupId, (m.get(c.itemGroupId) ?? 0) + 1);
  return m;
}, [itemCodes]);
```

Form fields: Category (`SelectField`, required), Product Family name (`TextField`, required), Prefix (`TextField`, required, uppercase), Model Prefix (`TextField`, required), Description (`TextField`), Active (`Toggle`).

Validation, enforcing invariant R1:

```tsx
const validate = () => {
  const e: Record<string, string> = {};
  if (!form.name.trim()) e.name = 'Product family name is required';
  if (!form.categoryId) e.categoryId = 'Category is required';
  const prefix = form.prefix.trim().toUpperCase();
  if (!prefix) e.prefix = 'Prefix is required';
  else if (!/^[A-Z]{2,6}$/.test(prefix)) e.prefix = 'Prefix must be 2–6 letters';
  else if (isPrefixTaken(prefix, itemGroups, form.id)) e.prefix = 'Prefix already in use';
  if (!form.modelPrefix.trim()) e.modelPrefix = 'Model prefix is required';
  setErrors(e);
  return Object.keys(e).length === 0;
};
```

The prefix input must be **disabled** when editing a group that already has item codes:

```tsx
<TextField
  label="Prefix"
  required
  value={form.prefix}
  error={errors.prefix}
  disabled={!isNew && groupHasItemCodes(form.id, itemCodes)}
  hint={
    !isNew && groupHasItemCodes(form.id, itemCodes)
      ? 'Locked — this series already has item codes.'
      : 'e.g. VTFM'
  }
  onChange={(e) => set('prefix', e.target.value.toUpperCase())}
/>
```

If `TextField` has no `hint` prop, render the sentence in a sibling `<p className="mt-1 text-xs text-surface-500">` instead — check the component's props in `src/components/ui/Field.tsx` before wiring.

- [ ] **Step 4: Verify**

```bash
pnpm lint && pnpm dev
```

Navigate to `/master/item-groups`. Confirm: 34 rows; the 3 families without masters show an amber "Not authored" badge; `Next Code` shows the next sequential code per family; editing a group with existing item codes disables the prefix input; creating a group with a duplicate prefix shows "Prefix already in use".

- [ ] **Step 5: Commit**

```bash
git add src/pages/master/ItemGroupMaster.tsx src/lib/featurePermissions.ts src/layout/nav.ts src/App.tsx src/data/roles.ts
git commit -m "feat(master): add Item Group Master with prefix uniqueness rules"
```

---

## Task 7: Decodification Master page

**Files:**
- Create: `src/pages/master/DecodificationMaster.tsx`
- Modify: `src/lib/featurePermissions.ts`, `src/layout/nav.ts`, `src/App.tsx`, `src/data/roles.ts`

**Interfaces:**
- Consumes: `decodificationMasters`, `itemGroups`, `upsertDecodificationMaster` from `useApp()`
- Produces: a route at `/master/decodification` behind the `decodification_master` module

- [ ] **Step 1: Register permission, nav and route**

Exactly as Task 6 Step 1–2, substituting `decodification_master`, label `Decodification Master`, path `/master/decodification`.

- [ ] **Step 2: Build the list view**

Create `src/pages/master/DecodificationMaster.tsx`. The list is one row per master:

```tsx
const columns: Column<DecodificationMaster>[] = [
  { key: 'name', header: 'Master', truncate: true, sticky: 'left',
    title: (r) => r.name, sortValue: (r) => r.name,
    render: (r) => <span className="font-medium text-surface-800">{r.name}</span> },
  { key: 'group', header: 'Item Group', width: '190px', truncate: true,
    render: (r) => <span className="text-surface-700">{groupById.get(r.itemGroupId)?.name ?? '—'}</span> },
  { key: 'version', header: 'Version', width: '84px',
    render: (r) => <span className="chip">v{r.version}</span> },
  { key: 'fields', header: 'Fields', width: '80px', align: 'right',
    sortValue: (r) => countRows(r).fields,
    render: (r) => countRows(r).fields },
  { key: 'options', header: 'Options', width: '88px', align: 'right',
    sortValue: (r) => countRows(r).options,
    render: (r) => countRows(r).options },
  { key: 'status', header: 'Status', width: '104px',
    render: (r) => <StatusBadge tone={r.active ? 'green' : 'gray'} label={r.active ? 'Active' : 'Inactive'} /> },
];
```

with:

```tsx
function countRows(m: DecodificationMaster) {
  let fields = 0;
  let options = 0;
  for (const b of m.blocks)
    for (const r of b.rows) {
      if (r.kind === 'field' || r.kind === 'select') fields += 1;
      if (r.kind === 'select' || r.kind === 'addons') options += r.options.length;
    }
  return { fields, options };
}
```

- [ ] **Step 3: Build the detail drawer**

Clicking a row opens a `Modal` (size `xl`) rendering every block and row read-only, grouped by section. This is the primary view — masters are large, so rendering is the priority and editing is scoped to option-level changes.

```tsx
{viewing?.blocks.map((block) => (
  <div key={block.id} className="mb-6">
    {viewing.blocks.length > 1 && (
      <h3 className="mb-2 text-sm font-semibold text-surface-800">{block.name}</h3>
    )}
    <div className="divide-y divide-surface-100 rounded-lg border border-surface-200">
      {block.rows.map((row) => {
        if (row.kind === 'section')
          return (
            <div key={row.id} className="bg-surface-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-surface-500">
              {row.label}
            </div>
          );
        if (row.kind === 'field')
          return (
            <div key={row.id} className="flex items-center justify-between px-3 py-2 text-sm">
              <span className="text-surface-700">{row.label}</span>
              <span className="text-surface-500">
                {row.control === 'boolean' ? 'Yes / No' : row.defaultValue || '—'}
              </span>
            </div>
          );
        return (
          <div key={row.id} className="px-3 py-2">
            <div className="mb-1 flex items-center gap-2 text-sm text-surface-700">
              <span>{row.label}</span>
              {row.kind === 'select' && row.codePosition !== undefined && (
                <span className="chip">pos {row.codePosition}</span>
              )}
              {row.kind === 'addons' && <span className="chip">add-ons</span>}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {row.options.map((o) => (
                <span
                  key={o.code}
                  title={o.note ?? undefined}
                  className={classNames(
                    'chip',
                    o.isDefault && 'ring-1 ring-brand-400',
                    o.requiresText && 'italic'
                  )}
                >
                  <span className="font-medium">{o.code}</span> — {o.label}
                  {o.note ? ' *' : ''}
                </span>
              ))}
            </div>
            {row.note && <p className="mt-1 text-xs text-surface-500">{row.note}</p>}
          </div>
        );
      })}
    </div>
  </div>
))}
```

- [ ] **Step 4: Add option editing**

Editing is limited to a single option's label, default flag, and price delta — the changes the client actually makes. Provide a small edit modal that takes `(blockId, rowId, code)`, mutates that option, and calls `upsertDecodificationMaster` with the modified master. The context callback already bumps `version` (Task 5 Step 9), which satisfies invariant R8 automatically.

Marking an option as default must clear the flag on its siblings:

```tsx
const setDefaultOption = (blockId: string, rowId: string, code: string) => {
  if (!viewing) return;
  upsertDecodificationMaster({
    ...viewing,
    blocks: viewing.blocks.map((b) =>
      b.id !== blockId
        ? b
        : {
            ...b,
            rows: b.rows.map((r) =>
              r.id !== rowId || (r.kind !== 'select' && r.kind !== 'addons')
                ? r
                : { ...r, options: r.options.map((o) => ({ ...o, isDefault: o.code === code })) }
            ),
          }
    ),
  });
};
```

- [ ] **Step 5: Verify**

```bash
pnpm lint && pnpm dev
```

Navigate to `/master/decodification`. Confirm: 31 rows; opening `Electromagnetic flowmeter — Datasheet` renders sections and coded options with the default ringed; the `Orifice plate with flange assembly` master shows **two** block headings (`Orifice Plate`, `ORF Flange Assembly`); options carrying a note show `*` and reveal the note on hover; changing a default bumps the version chip from `v1` to `v2`.

- [ ] **Step 6: Commit**

```bash
git add src/pages/master/DecodificationMaster.tsx src/lib/featurePermissions.ts src/layout/nav.ts src/App.tsx src/data/roles.ts
git commit -m "feat(master): add Decodification Master viewer and option editing"
```

---

## Task 8: Rework Item Master

**Files:**
- Modify: `src/pages/master/ItemMaster.tsx`

**Interfaces:**
- Consumes: `itemCodes`, `itemGroups`, `decodificationMasters`, `releaseItemCode`, `upsertItemCode` from `useApp()`; `nextItemCode`, `canReleaseItemCode`, `isSizeTaken` from `@/lib/itemCoding`
- Produces: nothing consumed by later tasks

This replaces the stop-gap edits from Task 5 Step 10 with the real group-first flow.

- [ ] **Step 1: Replace the create flow with group-first selection**

The "Add Item" modal must ask for the group **before** anything else, then show the generated code read-only. Form state:

```tsx
interface ItemCodeDraft {
  id: string;
  itemGroupId: string;
  size: string;
  name: string;
  hsnCode: string;
  unit: string;
  unitPrice: number;
  active: boolean;
}

const emptyDraft = (): ItemCodeDraft => ({
  id: '', itemGroupId: '', size: '', name: '', hsnCode: '', unit: 'Nos',
  unitPrice: 0, active: true,
});
```

Group select — only groups that can actually release a code (invariant R2):

```tsx
const releasableGroups = useMemo(
  () => itemGroups.filter((g) => canReleaseItemCode(g, decodificationMasters).ok),
  [itemGroups, decodificationMasters]
);
```

```tsx
<SelectField
  label="Item Group"
  required
  value={form.itemGroupId}
  error={errors.itemGroupId}
  disabled={!isNew}
  options={releasableGroups.map((g) => ({ value: g.id, label: `${g.name} (${g.prefix})` }))}
  placeholder="Select a product family…"
  onChange={(e) => set('itemGroupId', e.target.value)}
/>
```

- [ ] **Step 2: Show the generated code and inherited master read-only**

The modal receives the row being edited as an `editing: ItemCode | null` prop (mirroring the existing `ItemFormModal` at `src/pages/master/ItemMaster.tsx:312`). Derive the displayed code from it, so new rows show the *next* code and existing rows show their own:

```tsx
const selectedGroup = itemGroups.find((g) => g.id === form.itemGroupId) ?? null;

const displayCode = isNew
  ? selectedGroup
    ? nextItemCode(selectedGroup)
    : '—'
  : (editing?.code ?? '—');
```

Directly below the group select:

```tsx
{selectedGroup && (
  <div className="sm:col-span-2 rounded-lg border border-surface-200 bg-surface-50 p-3">
    <DescList
      items={[
        {
          label: 'Item Code',
          value: <span className="font-medium text-surface-800">{displayCode}</span>,
        },
        {
          label: 'Decodification Master',
          value: masterById.get(selectedGroup.decodificationMasterId ?? '')?.name ?? '—',
        },
      ]}
    />
    <p className="mt-2 text-xs text-surface-500">
      Generated from the group prefix and the next number in the series. Not editable.
    </p>
  </div>
)}
```

There must be **no** editable code input anywhere on this page.

- [ ] **Step 3: Validate size uniqueness**

```tsx
const validate = () => {
  const e: Record<string, string> = {};
  if (!form.itemGroupId) e.itemGroupId = 'Item group is required';
  if (!form.size.trim()) e.size = 'Size is required';
  else if (isSizeTaken(form.itemGroupId, form.size, itemCodes, form.id))
    e.size = 'This size already has an item code in this group';
  if (!form.name.trim()) e.name = 'Item name is required';
  if (!form.hsnCode.trim()) e.hsnCode = 'HSN code is required';
  if (form.unitPrice <= 0) e.unitPrice = 'Unit price must be greater than 0';
  setErrors(e);
  return Object.keys(e).length === 0;
};
```

- [ ] **Step 4: Submit through `releaseItemCode`**

The modal takes an `onSaved: (saved: ItemCode) => void` prop — the parent uses it to close the modal and raise a toast, exactly as the current `onSave` prop does at `src/pages/master/ItemMaster.tsx:263`.

```tsx
const submit = () => {
  if (!validate()) return;
  const group = itemGroups.find((g) => g.id === form.itemGroupId);
  if (!group?.decodificationMasterId) return;

  if (isNew) {
    // releaseItemCode assigns id + code and consumes the group's sequence (R3).
    onSaved(
      releaseItemCode({
        itemGroupId: form.itemGroupId,
        decodificationMasterId: group.decodificationMasterId,
        size: form.size.trim(),
        name: form.name.trim(),
        hsnCode: form.hsnCode,
        unit: form.unit,
        unitPrice: form.unitPrice,
        active: form.active,
      })
    );
    return;
  }

  if (!editing) return;
  // id, code, itemGroupId and decodificationMasterId are all immutable on edit.
  const updated: ItemCode = {
    ...editing,
    size: form.size.trim(),
    name: form.name.trim(),
    hsnCode: form.hsnCode,
    unit: form.unit,
    unitPrice: form.unitPrice,
    active: form.active,
  };
  upsertItemCode(updated);
  onSaved(updated);
};
```

- [ ] **Step 5: Update table, filters and export**

Replace the deleted Category filter with an **Item Group** filter (`FilterSelect` over `itemGroups`). Table columns become: Item Code (sticky), Item Name, Group, Size, HSN, Unit, Unit Price, Status, Actions. Update `exportCSV`'s header and rows to `['Item Code','Item Name','Item Group','Size','HSN Code','Unit','Unit Price','Status']`.

Add an empty-state guard for the case where no group can release yet:

```tsx
{releasableGroups.length === 0 && (
  <p className="text-sm text-amber-700">
    No item group has an active decodification master yet. Create the group and its
    master before releasing item codes.
  </p>
)}
```

- [ ] **Step 6: Surface master mismatches (invariant R10)**

An item code keeps the master it was released against. If its group is later re-pointed at a different master, the tag is deliberately **not** rewritten — but the divergence must be visible rather than silent. Add to the Item Name column's render:

```tsx
const groupById = useMemo(
  () => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);

/** R10: the group moved to a different master after this code was released. */
const hasMasterMismatch = (c: ItemCode): boolean => {
  const g = groupById.get(c.itemGroupId);
  return !!g?.decodificationMasterId && g.decodificationMasterId !== c.decodificationMasterId;
};
```

```tsx
{
  key: 'name',
  header: 'Item Name / Description',
  truncate: true,
  title: (r) => r.name,
  sortValue: (r) => r.name,
  render: (r) => (
    <span className="flex items-center gap-1.5">
      <span className="text-surface-700">{r.name}</span>
      {hasMasterMismatch(r) && (
        <StatusBadge
          tone="amber"
          label="Master moved"
          title="This code's group now points at a different decodification master."
        />
      )}
    </span>
  ),
}
```

If `StatusBadge` has no `title` prop, wrap it in a `<span title="…">` instead — check `src/components/ui/StatusBadge.tsx` first.

- [ ] **Step 7: Verify**

```bash
pnpm lint && pnpm dev
```

At `/master/items`: filter by Item Group works; "Add Item" shows the group select first and the code read-only; picking `Vortex flowmeter` shows `VTFM-0004` (or whatever the seeded next is); saving creates that code and the next open shows `VTFM-0005`; re-using an existing size in the same group shows the duplicate-size error; the 3 families without masters never appear in the group dropdown; editing an existing code shows its own code, not the next one.

- [ ] **Step 8: Commit**

```bash
git add src/pages/master/ItemMaster.tsx
git commit -m "feat(master): generate item codes from group prefix and sequence"
```

---

## Task 9: Quotation and Sales Order line integration

**Files:**
- Create: `src/components/ui/DecodificationPanel.tsx`
- Modify: `src/components/ui/ItemLineEditor.tsx:44`
- Modify: `src/components/ui/index.ts` (export the panel)

**Interfaces:**
- Consumes: `initLineDecodification`, `recompose`, `masterForItemCode`, `isStale`, `toItemTechnical` from `@/lib/decodification`
- Produces: nothing consumed by later tasks

- [ ] **Step 1: Auto-load the master on selection (invariant R6)**

In `src/components/ui/ItemLineEditor.tsx`, the component already receives `catalog`. Add two props to its interface:

```ts
  groups: ItemGroup[];
  masters: DecodificationMaster[];
```

Pass them from every call site (`grep -rn "ItemLineEditor" src` to find them; supply `itemGroups` and `decodificationMasters` from `useApp()`).

Extend `onSelectItem` (line 44) so choosing an item code initialises the line's decodification block:

```ts
const onSelectItem = (id: string, itemId: string) => {
  const cat = catalog.find((c) => c.id === itemId);
  if (!cat) {
    patchLine(id, {
      itemId: '', itemCode: '', itemName: '', description: '',
      hsnCode: '', unit: '', unitPrice: 0, decodification: undefined,
    });
    return;
  }
  const line = items.find((l) => l.id === id);
  const group = groups.find((g) => g.id === cat.itemGroupId);
  const master = masterForItemCode(cat, masters);
  const patch: Partial<LineItem> = {
    itemId: cat.id,
    itemCode: cat.code,
    itemName: cat.name,
    description: cat.name,
    hsnCode: cat.hsnCode,
    unit: cat.unit,
    unitPrice: cat.unitPrice,
  };
  if (group && master) {
    patch.decodification = initLineDecodification(group, master);
    patch.technical = toItemTechnical(master, patch.decodification);
  }
  if (line) patchLine(id, patch);
};
```

Keep the existing `defaultItemTechnical` call as the fallback for lines with no master.

- [ ] **Step 2: Build the panel**

Create `src/components/ui/DecodificationPanel.tsx`. It renders the master's rows as controls bound to `LineDecodification.values`, and recomposes the model number on every change.

```tsx
interface DecodificationPanelProps {
  group: ItemGroup;
  master: DecodificationMaster;
  value: LineDecodification;
  onChange: (next: LineDecodification) => void;
  readOnly?: boolean;
}

export function DecodificationPanel({
  group, master, value, onChange, readOnly,
}: DecodificationPanelProps) {
  const setValue = (key: string, patch: SpecValue) =>
    onChange(recompose(group, master, {
      ...value,
      values: { ...value.values, [key]: { ...value.values[key], ...patch } },
    }));

  const toggleAddOn = (code: string) =>
    onChange(recompose(group, master, {
      ...value,
      addOns: value.addOns.includes(code)
        ? value.addOns.filter((c) => c !== code)
        : [...value.addOns, code],
    }));

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-surface-50 px-3 py-2">
        <span className="text-xs uppercase tracking-wide text-surface-500">Decodification No.</span>
        <div className="font-mono text-sm text-surface-800">{value.composedModelNo}</div>
      </div>
      {isStale(value, master) && (
        <div className="flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
          <span className="text-amber-800">
            Master updated to v{master.version}; this line uses v{value.masterVersion}.
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onChange(initLineDecodification(group, master))}
          >
            Refresh from master
          </Button>
        </div>
      )}
      {master.blocks.map((block) => (
        <div key={block.id}>
          {master.blocks.length > 1 && (
            <h4 className="mb-2 text-sm font-semibold text-surface-800">{block.name}</h4>
          )}
          {block.rows.map((row) => {
            if (row.kind === 'section')
              return (
                <div key={row.id} className="mt-3 mb-1 text-xs font-semibold uppercase tracking-wide text-surface-500">
                  {row.label}
                </div>
              );
            if (row.kind === 'addons')
              return (
                <div key={row.id} className="mb-2 flex flex-wrap gap-1.5">
                  {row.options.map((o) => (
                    <button
                      key={o.code}
                      type="button"
                      disabled={readOnly}
                      onClick={() => toggleAddOn(o.code)}
                      className={classNames(
                        'chip',
                        value.addOns.includes(o.code) && 'bg-brand-100 text-brand-800'
                      )}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              );
            if (row.kind === 'field')
              return (
                <TextField
                  key={row.id}
                  label={row.label}
                  disabled={readOnly}
                  value={value.values[row.key]?.text ?? ''}
                  onChange={(e) => setValue(row.key, { text: e.target.value })}
                />
              );
            const selected = row.options.find((o) => o.code === value.values[row.key]?.optionCode);
            return (
              <div key={row.id} className="mb-2">
                <SelectField
                  label={row.label}
                  disabled={readOnly}
                  value={value.values[row.key]?.optionCode ?? ''}
                  placeholder="Select…"
                  options={row.options.map((o) => ({ value: o.code, label: `${o.code} — ${o.label}` }))}
                  onChange={(e) => setValue(row.key, { optionCode: e.target.value, text: '' })}
                />
                {selected?.requiresText && (
                  <TextField
                    label="Specify"
                    disabled={readOnly}
                    value={value.values[row.key]?.text ?? ''}
                    onChange={(e) => setValue(row.key, { text: e.target.value })}
                  />
                )}
                {selected?.note && (
                  <p className="mt-1 text-xs text-surface-500">{selected.note}</p>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
```

Export it from `src/components/ui/index.ts` alongside the other components.

- [ ] **Step 3: Mount the panel in the line editor**

`ItemLineEditor` already renders an expandable technical block per line (around line 280). Inside that expanded area, resolve the line's group and master from the props added in Step 1, then render `DecodificationPanel` when both resolve. Keep the existing free-text `MiniField` grid as the fallback so lines with no master still work.

```tsx
{(() => {
  const catalogItem = catalog.find((c) => c.id === line.itemId);
  const lineGroup = catalogItem
    ? groups.find((g) => g.id === catalogItem.itemGroupId)
    : undefined;
  const lineMaster = catalogItem ? masterForItemCode(catalogItem, masters) : null;

  if (!line.decodification || !lineGroup || !lineMaster) {
    return <MiniFieldGrid line={line} onPatch={patchLine} />; // existing fallback
  }

  return (
    <DecodificationPanel
      group={lineGroup}
      master={lineMaster}
      value={line.decodification}
      onChange={(next) =>
        patchLine(line.id, {
          decodification: next,
          technical: toItemTechnical(lineMaster, next),
        })
      }
    />
  );
})()}
```

`MiniFieldGrid` above is a placeholder name for whatever the file currently renders in that expanded area — do not create a new component. Extract the existing `MiniField` markup into a local function component with that name so both branches read cleanly, or inline the existing JSX in the fallback branch.

- [ ] **Step 4: Verify**

```bash
pnpm lint && pnpm dev
```

Then, in the browser:
1. Open Create Sales Order (`/sales-orders/create`) and add a line.
2. Select item code `EMFM-0001`. **Expect:** the technical block populates automatically with the master's fields, all defaults pre-selected, and a Decodification No. reading `FMIPL-EMFM-…`.
3. Change `PROCESS CONNECTION TYPE` from `F` to `W`. **Expect:** the Decodification No. updates immediately, with `W` replacing `F` in the correct position.
4. Select a `Custom` option. **Expect:** a "Specify" text input appears beneath it.
5. Tick an accessory. **Expect:** its code appends to the Decodification No.
6. Open `/master/decodification`, change a default on the Electromagnetic master, return to the line. **Expect:** the amber "Master updated to v2" bar with a working "Refresh from master" button.
7. Confirm the Sales Order document view still renders the technical block (`SalesOrderDocument.tsx:83` reads `decodificationNo`, now fed from `composedModelNo`).

- [ ] **Step 5: Commit**

```bash
git add src/components/ui/DecodificationPanel.tsx src/components/ui/ItemLineEditor.tsx src/components/ui/index.ts
git commit -m "feat(quotation): load decodification master on item code selection"
```

---

## Verification checklist

Run after Task 9. Each line maps to a spec invariant.

- [ ] **R1** — `/master/item-groups`: duplicate prefix rejected; prefix input disabled for a group with existing codes
- [ ] **R2** — `/master/items`: the 3 master-less families never appear in the group dropdown
- [ ] **R3** — creating two item codes in one group yields consecutive zero-padded codes; no code input is editable anywhere
- [ ] **R4** — a created item code carries both `itemGroupId` and `decodificationMasterId` (check React DevTools or a `console.log`)
- [ ] **R5** — re-using a size within a group is rejected
- [ ] **R6** — selecting an item code on a line auto-loads its master with no further action
- [ ] **R7** — changing an option on a line leaves `/master/decodification` unchanged
- [ ] **R8** — editing a master bumps its version; existing lines show the stale bar rather than silently changing
- [ ] **R9** — deactivating a master removes its group from the Item Master dropdown; existing lines still render
- [ ] **R10** — re-pointing a group at another master leaves released codes tagged to the old one and shows the "Master moved" badge
- [ ] **Two identifiers** — the line shows item code `EMFM-0001` and decodification no. `FMIPL-EMFM-…` as distinct values
- [ ] **Composite** — the Orifice master renders two named blocks
- [ ] `pnpm lint` exits 0
- [ ] `pnpm build` succeeds
