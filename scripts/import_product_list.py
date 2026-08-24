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
