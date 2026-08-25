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
# The orifice sheet holds TWO products side by side. The client quotes them as
# two codes on one customer line, so each becomes its own group with its own
# codes rather than two blocks inside one master.
ORIFICE_SPLIT = [
    {"block": 1, "slug": "orifice-plate", "name": "Orifice Plate", "prefix": "ORFP",
     "companion": "igrp-orf-flange-assembly", "label": "Flange assembly"},
    {"block": 6, "slug": "orf-flange-assembly", "name": "ORF Flange Assembly", "prefix": "ORFA",
     "companion": "igrp-orifice-plate", "label": "Orifice plate", "companion_only": True},
]
# Orifice finished-good codes run 15 mm to 600 mm.
ORIFICE_SIZES = ["15 NB", "25 NB", "40 NB", "50 NB", "80 NB", "100 NB", "150 NB",
                 "200 NB", "250 NB", "300 NB", "400 NB", "500 NB", "600 NB"]

# The axis each family catalogues its variants on, named exactly as the sheet
# names it. Where the sheet enumerates the axis as a CODED option group, item
# codes are released from those options and the group binds to that row.
#
# A free-text operating condition is never an axis. 'Flow Range (Min./Max.)'
# and 'Measuring Range' state the customer's duty, and the review was explicit
# that a duty must not pick an item code; PRESSURE RANGE TYPE and SENSOR RANGE
# are different things -- coded, stocked product variants.
VARIANT_AXIS = {
    "Ultrasonic flwometer - Clamp on type": ("SENSOR SIZE", "size"),
    "Metal tube rotameter": ("F/F LENGTH", "length"),
    "Reflex level gauge": ("MAIN CHAMBER SIZE", "size"),
    "Transparent level gauge": ("MAIN CHAMBER SIZE", "size"),
    "Float & board level inidcator": ("PROCESS CONNECTION SIZE", "size"),
    "Displacer type level switch": ("NO. OF SET POINTS", "count"),
    "Top mounted level switch": ("FLOAT SIZES", "size"),
    "Side mounted level switch": ("FLOAT SIZES", "size"),
    "Ultrasonic level transmitter": ("SENSOR RANGE", "range"),
    "Radar level transmitter": ("SENSOR RANGE", "range"),
    "Hydrostatic level transmitter": ("SENSOR RANGE", "range"),
    "Differential pressure transmitter": ("PRESSURE RANGE SELECTION", "range"),
    "Smart pressure transmitter": ("PRESSURE RANGE TYPE", "range"),
    "Miniature pressure transmitter": ("PRESSURE RANGE TYPE", "range"),
}

# Families whose sheet does not enumerate an axis are catalogued on line size,
# which the sheet leaves as free text. These released sizes are prototype seed,
# not workbook data.
SIZES_BY_CATEGORY = {
    "Flow Meters": ["DN25", "DN50", "DN80", "DN100"],
    "Rotameters": ["DN15", "DN25", "DN50"],
    "Level indicator": ["500 mm", "1000 mm", "1500 mm"],
    "Switches": ["1/2\" NPT", "3/4\" NPT", "1\" NPT"],
    "Level transmitter": ["1 1/2\" NPT", "DN80", "DN100"],
    "Pressure transmitter": ["1/2\" NPT", "3/4\" NPT", "DN25"],
    "Sight glass": ["DN25", "DN50", "DN80"],
}

SIZE_STD_RE = [
    (re.compile(r"^DN", re.I), "DN"),
    (re.compile(r"\bNB\b", re.I), "NB"),
    (re.compile(r"NPT|BSP|\"", re.I), "THREAD"),
    (re.compile(r"\bmm\b|\bMTR", re.I), "LENGTH"),
]


def size_standard(values):
    """How this family writes its sizes, from the values themselves."""
    for rx, std in SIZE_STD_RE:
        if any(rx.search(v) for v in values):
            return std
    return "OTHER"


# The catalogued value, with the sheet's qualifying prose trimmed off:
# 'Small: 15NB to 100NB' -> 'Small', '40 X 40 only PP' -> '40 X 40'. A hyphen
# ends the value only when prose follows it — '0.6 KPA - 6 Kpa' is one range,
# not a value plus a caveat.
RANGE_TAIL_RE = re.compile(r"^[\d.]+\s*[A-Za-z]{0,4}\.?$")
HYPHEN_SPLIT_RE = re.compile(r"^(.+?)\s+-\s+(.+)$")


def variant_value(label):
    s = re.split(r"\s+only\s+", label, maxsplit=1, flags=re.I)[0].strip()
    s = s.split(":", 1)[0].strip()
    m = HYPHEN_SPLIT_RE.match(s)
    if m and not RANGE_TAIL_RE.match(m.group(2).strip()):
        s = m.group(1).strip()
    return s or label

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

CODE_STYLE_RE = re.compile(r"^[A-Z]{1,4}\d?$")
STOPWORDS = {"of", "and", "with", "the", "for", "no", "nos", "type"}


def component_code(label, taken):
    """Short uppercase code in the client's own style: 'Drain Valve' -> 'DV'."""
    words = [w for w in re.findall(r"[A-Za-z]+", label) if w.lower() not in STOPWORDS]
    if not words:
        words = re.findall(r"[A-Za-z]+", label) or ["X"]
    code = "".join(w[0] for w in words).upper()[:4] if len(words) > 1 else words[0][:3].upper()
    base, n = code, 2
    while code in taken:
        code = f"{base}{n}"
        n += 1
    taken.add(code)
    return code

# 'Drain Valve Size' + 'Drain Valve MOC' describe ONE component, and the sheet
# spells its attributes out as free text; the suffix rows collapse into that
# component's own rows rather than standing as two separate components.
ATTR_SUFFIX_RE = re.compile(r"^(.*?)\s+(size|moc|material|type)$", re.I)
ATTR_LABELS = {"size": "Size", "moc": "MOC", "material": "Material", "type": "Type"}
QTY_RE = re.compile(r"(\d+)\s*(Nos?|Sets?|MTR|Mtrs?|Pcs?)\b", re.I)
NOT_SUPPLIED = {"", "NA", "N/A", "NOT APPLICABLE", "-"}
ABSENCE_RE = re.compile(r"^(not applicable|n/?a|none|nil)$", re.I)


def parse_qty(value):
    m = QTY_RE.search(value)
    if not m:
        return None, None
    unit = m.group(2).lower()
    unit = "Mtr" if unit.startswith("mtr") else ("Set" if unit.startswith("set") else "Nos")
    return int(m.group(1)), unit


# --- Engineering traits -----------------------------------------------------
# Which option groups describe a part that touches the process medium, and how
# each material behaves there. Seeded from the sheet's own vocabulary because
# hand-tagging 361 option groups is not a real option; both are editable per
# master afterwards.
#
# The sheet spells 'connection' three ways ('CONNETION', 'CONNTECTION'), so the
# pattern is deliberately loose about that word.
WETTED_RE = re.compile(
    r"WETTED|FLOW\s?TUBE|FLOWTUBE|PROCESS\s+CONN|ELECTRODE|EARTHING\s+MOC|"
    r"FLOAT|DIAPHGRAM|DIAPHRAGM|SENSOR\s+MOC|LININ|MAIN\s+CHAMBER|CAGE|"
    r"BODY\s+MOC|BODY\s+HOUSING|VALVE|ORIFICE\s+PLATE|GLASS|SPRING|STEM|"
    r"DISPLACER|PROBE|TRIM|CARRIER\s+RING|INDUCED\s+PIPE|GLAND\s+MOC|"
    r"COVER\s+PLATE|GUIDED\s+PIPE|SPRING\s+PIPE|FLAT\s+TYPE|FLANGE\s+TYPE",
    re.I,
)
# A group has to describe a physical part at all before contact means anything.
PART_RE = re.compile(
    r"MOC|MATERIAL|TYPE|STD|SIZE|CHAMBER|PLATE|TUBE|FLOAT|GLASS|VALVE|"
    r"HOUSING|ENCLOSURE|LINER|LININ|RING|PIPE|STEM|SCALE|GLAND|BODY|CAGE",
    re.I,
)
# Cable glands and enclosures are parts, but they sit outside the process.
NEVER_WETTED_RE = re.compile(
    r"CABLE|ENCLOSURE|DISPLAY|JACKET|SCALE|POWER|OUTPUT|COMMUNICAT|WIRING|"
    r"WIRE\s+TYPE|PROTECTION|MOUNTING|INDICATOR|ANCHOR|PULLEY|BRACKET|FASTENER|"
    r"U-BOLT|POINTER|SWITCH|CONTACT\s+TYPE|COIL\s+HOUSING",
    re.I,
)

TRAIT_RULES = [
    (re.compile(r"PTFE|TEFLON|PFA|PVDF|HASTALLOY|HASTELLOY|TANTAL", re.I),
     ["chemically_inert"]),
    (re.compile(r"\bSS\s*316", re.I), ["corrosion_resistant"]),
    (re.compile(r"\bSS\s*304", re.I), ["chloride_sensitive"]),
    (re.compile(r"\bMS\b|MILD\s+STEEL|\bCS\b|CARBON\s+STEEL|\bGI\b|BRASS", re.I),
     ["corrosion_prone"]),
    (re.compile(r"\bPP\b|POLY\s?PROPELENE|POLYPROPYLENE|\bPVC\b|ACRYLIC|\bABS\b", re.I),
     ["chemically_inert", "temperature_limited"]),
    (re.compile(r"BOROSILICATE|\bGLASS\b", re.I), ["brittle"]),
    (re.compile(r"ALUMINIUM|ALUMINUM", re.I), ["corrosion_prone"]),
]


def contact_of(label):
    """'wetted' / 'non_wetted' for a group that describes a part, else None."""
    if not PART_RE.search(label):
        return None
    if NEVER_WETTED_RE.search(label):
        return "non_wetted"
    return "wetted" if WETTED_RE.search(label) else "non_wetted"


def traits_of(option_label):
    """Service behaviour of a material, from the way the sheet names it."""
    out = []
    for rx, traits in TRAIT_RULES:
        if rx.search(option_label):
            for t in traits:
                if t not in out:
                    out.append(t)
    # A lined base metal behaves as its lining, not as the metal underneath.
    if "chemically_inert" in out:
        for gone in ("corrosion_prone", "chloride_sensitive", "corrosion_resistant"):
            if gone in out:
                out.remove(gone)
    return out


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


def is_header(label, value, nxt):
    """
    A section/option-group heading. Most are a bare caps label, but 17 of them
    carry a qualifier in the value column ('ELECTRODE MATERIAL | 4 Nos',
    'EARTHING MOC | (Same as Electrode MOC...)'). Those are still headings, and
    reading them as fields swallowed their options as loose rows — so a valued
    caps label counts as a heading when coded options follow it.
    """
    if not label or label != label.upper() or len(label) <= 3:
        return False
    if not value:
        return True
    # 'EL 2 | SS 316L' is an option of the open group, never a heading.
    if is_code_token(label):
        return False
    return is_code_token(nxt[0]) and bool(nxt[1])


# Most option codes are alphanumeric ('WP3', 'FS1'), but the size groups are
# coded by the size itself — MAIN CHAMBER SIZE runs 38 / 45, PROCESS CONNECTION
# SIZE runs 1 / 1.5 / 2.
NUMERIC_CODE_RE = re.compile(r"^\d+(\.\d+)?$")


def is_code_token(label):
    if not label or len(label) > 10 or label.endswith("."):
        return False
    return bool(
        re.match(r"^[A-Za-z][A-Za-z0-9 ()/.\-]{0,9}$", label)
        or NUMERIC_CODE_RE.match(label)
    )


def read_rows(ws, off):
    """Yield (label, value) for one column block. off=1 -> B..E, off=6 -> G..J."""
    for row in ws.iter_rows(min_row=3, max_row=ws.max_row, max_col=ws.max_column):
        cells = [clean(c.value) for c in row]
        if len(cells) < off + 4:
            continue
        label, value = cells[off + 1], cells[off + 2]
        if label or value:
            yield label, value


COMPONENT_SECTIONS = ("ACCESSOR", "SCOPE OF SUPPLY", "DP ASSEMBLY", "FLANGE ASSEMBLY")


def is_component_section(label):
    return any(k in label for k in COMPONENT_SECTIONS)


def parse_block(ws, off, block_name):
    """Turn one column block into (SpecRow dicts, authored model prefix)."""
    raw = list(read_rows(ws, off))
    rows, pending, code_pos = [], None, 0
    comp_codes = set()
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

        nxt = raw[i + 1] if i + 1 < len(raw) else ("", "")
        if is_header(label, value, nxt):
            flush()
            following_is_option = is_code_token(nxt[0]) and bool(nxt[1])
            # The heading's own value is a caveat about the group, not a datum.
            head_note = clean(value).strip("()") if value else ""
            if is_component_section(label):
                pending = {"kind": "components", "id": "", "label": label, "options": []}
            elif following_is_option:
                code_pos += 1
                pending = {
                    "kind": "select", "id": "", "key": slug(label), "label": label,
                    "codePosition": code_pos, "options": [],
                }
                contact = contact_of(label)
                if contact:
                    pending["contact"] = contact
            else:
                rows.append({"kind": "section", "id": "", "label": label})
            if head_note and pending is not None:
                pending["note"] = head_note
            continue

        # An option row belongs to the open select/addons block.
        if (
            pending is not None
            and is_code_token(label)
            and value
            and (pending["kind"] != "components" or CODE_STYLE_RE.match(label))
        ):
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
            if pending["kind"] == "components":
                # 'NA | Not Applicable' is the sheet saying no accessory is
                # supplied. Carrying it as a component put a part called "Not
                # Applicable" in the scope of supply and an -NA segment in the
                # decodification number.
                if ABSENCE_RE.match(opt["label"]):
                    continue
                qty, unit = parse_qty(value)
                if qty:
                    opt["quantity"] = qty
                    opt["unit"] = unit
            if pending["kind"] == "select":
                traits = traits_of(opt["label"])
                if traits:
                    opt["traits"] = traits
            if CUSTOM_RE.match(label) or re.search(r"\bmention\b", value, re.I):
                opt["requiresText"] = True
                opt["label"] = "Custom"
                note = ""  # '(Mention)' says nothing once requiresText is set
            if note:
                opt["note"] = note
            pending["options"].append(opt)
            continue

        # Inside a component section a descriptive label IS the component, and a
        # 'Size'/'MOC' suffix marks an attribute of the component named before it.
        if pending is not None and pending["kind"] == "components" and label and value:
            m = ATTR_SUFFIX_RE.match(label)
            stem = m.group(1).strip() if m else label
            supplied = value.strip().upper() not in NOT_SUPPLIED

            opt = next((o for o in pending["options"] if o["label"] == stem), None)
            if opt is None:
                opt = {
                    "code": component_code(stem, comp_codes),
                    "label": stem,
                    "isDefault": False,
                }
                pending["options"].append(opt)

            qty, unit = parse_qty(value)
            if qty:
                opt["quantity"] = qty
                opt["unit"] = unit
            if supplied:
                opt["isDefault"] = True

            if m:
                attr = m.group(2).lower()
                sub = {
                    "kind": "field", "id": "", "key": attr,
                    "label": ATTR_LABELS[attr], "control": "text",
                }
                if value:
                    sub["defaultValue"] = value
                opt.setdefault("rows", []).append(sub)
            elif supplied:
                opt["note"] = value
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
    rows = [r for r in rows if r["kind"] not in ("select", "components") or r["options"]]
    for n, r in enumerate(rows):
        r["id"] = f"{block_name}-r{n:03d}"
        if r["kind"] != "components":
            continue
        for o in r["options"]:
            for k, sub in enumerate(o.get("rows", [])):
                sub["id"] = f"{r['id']}-{o['code'].lower()}-{k}"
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

        # Orifice: emit two independent groups, each with its own master+codes.
        if ws is not None and ws.title.strip() == "Orifice plate with assembly":
            for spec in ORIFICE_SPLIT:
                rws, _ = parse_block(ws, spec["block"], spec["slug"])
                mid = f"idec-{spec['slug']}"
                gid = f"igrp-{spec['slug']}"
                masters.append({
                    "id": mid, "itemGroupId": gid,
                    "name": f"{spec['name']} — Datasheet", "version": 1,
                    "blocks": [{"id": f"blk-{spec['slug']}", "name": spec["name"], "rows": rws}],
                    "active": True,
                })
                groups.append({
                    "id": gid, "categoryId": cat_ids[cat_name], "name": spec["name"],
                    "prefix": spec["prefix"], "modelPrefix": f"FMIPL-{spec['prefix']}-",
                    "nextSequence": len(ORIFICE_SIZES) + 1,
                    "decodificationMasterId": mid,
                    "variantAxis": {"label": "Line Size", "kind": "size",
                                    "sizeStandard": "NB"},
                    "companionGroupId": spec["companion"],
                    "companionLabel": spec["label"],
                    "matchSizeWithCompanion": True,
                    "isCompanionOnly": spec.get("companion_only", False),
                    "active": True,
                })
                for n, size in enumerate(ORIFICE_SIZES, start=1):
                    codes.append({
                        "id": f"itc-{spec['slug']}-{n}",
                        "itemGroupId": gid, "decodificationMasterId": mid,
                        "code": f"{spec['prefix']}-{n:04d}", "variantValue": size,
                        "goodsType": "finished",
                        "name": f"{spec['name']} {size}",
                        "hsnCode": "9026", "unit": "Nos",
                        "unitPrice": 4200 + n * 1850, "active": True,
                    })
            continue

        master_id = None
        authored = ""
        if ws is not None:
            blocks = []
            rws, authored = parse_block(ws, 1, slug(fam))
            blocks.append({"id": f"blk-{slug(fam)}", "name": fam, "rows": rws})

            master_id = f"idec-{slug(fam)}"
            masters.append({
                "id": master_id, "itemGroupId": gid,
                "name": f"{fam} — Datasheet", "version": 1,
                "blocks": blocks, "active": True,
            })

        abbr = PREFIXES.get(fam, "".join(w[0] for w in fam.split())[:4].upper())

        # Prefer the axis the sheet itself enumerates; fall back to line size.
        axis_label, axis_kind = VARIANT_AXIS.get(fam, ("Line Size", "size"))
        axis = {"label": axis_label.title() if axis_label.isupper() else axis_label,
                "kind": axis_kind}
        variants = []
        if master_id:
            row = next(
                (r for b in masters[-1]["blocks"] for r in b["rows"]
                 if r["kind"] == "select" and r["label"].upper() == axis_label.upper()),
                None,
            )
            if row:
                axis["masterKey"] = row["key"]
                variants = [variant_value(o["label"]) for o in row["options"]
                            if not o.get("requiresText")]
            else:
                variants = SIZES_BY_CATEGORY.get(cat_name, ["Standard"])
        if axis_kind == "size" and variants:
            axis["sizeStandard"] = size_standard(variants)

        groups.append({
            "id": gid, "categoryId": cat_ids[cat_name], "name": fam,
            "prefix": abbr,
            "modelPrefix": authored or f"FMIPL-{abbr}-",
            "nextSequence": len(variants) + 1,
            "decodificationMasterId": master_id,
            "variantAxis": axis,
            "active": True,
        })

        for n, variant in enumerate(variants, start=1):
            seq_counter += 1
            codes.append({
                "id": f"itc-{slug(fam)}-{n}",
                "itemGroupId": gid, "decodificationMasterId": master_id,
                "code": f"{abbr}-{n:04d}", "variantValue": variant,
                "goodsType": "finished",
                "name": f"{fam} {variant}",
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
                for r in b["rows"] if r["kind"] in ("select", "components"))
    n_comp = sum(len(r["options"]) for m in masters for b in m["blocks"]
                 for r in b["rows"] if r["kind"] == "components")
    n_attr = sum(len(o.get("rows", [])) for m in masters for b in m["blocks"]
                 for r in b["rows"] if r["kind"] == "components" for o in r["options"])
    n_req = sum(1 for m in masters for b in m["blocks"] for r in b["rows"]
                if r["kind"] in ("select", "components")
                for o in r["options"] if o.get("requiresText"))
    print("=== import summary ===")
    print(f"categories            : {len(cat_out)}   (expect 7)")
    print(f"groups                : {len(groups)}    (34 families, orifice split in two = 35)")
    print(f"masters authored      : {len(masters)}   (expect 31)")
    print(f"groups w/o master     : {sum(1 for g in groups if not g['decodificationMasterId'])}   (expect 3)")
    print(f"item codes seeded     : {len(codes)}")
    print(f"options total         : {n_opt}")
    print(f"custom(mention) opts  : {n_req}")
    print(f"component options     : {n_comp}")
    print(f"  attribute rows      : {n_attr}")
    wet = sum(1 for m in masters for b in m["blocks"] for r in b["rows"]
              if r["kind"] == "select" and r.get("contact") == "wetted")
    dry = sum(1 for m in masters for b in m["blocks"] for r in b["rows"]
              if r["kind"] == "select" and r.get("contact") == "non_wetted")
    tagged = sum(1 for m in masters for b in m["blocks"] for r in b["rows"]
                 if r["kind"] == "select" for o in r["options"] if o.get("traits"))
    print(f"wetted / non-wetted   : {wet} / {dry}   (rest not a physical part)")
    print(f"options with traits   : {tagged}")
    print(f"axis from datasheet   : {sum(1 for g in groups if g['variantAxis'].get('masterKey'))}"
          f"  (rest catalogue on line size)")
    print(f"defaults marked       : {sum(1 for m in masters for b in m['blocks'] for r in b['rows'] if r['kind'] in ('select','components') for o in r['options'] if o['isDefault'])}")


if __name__ == "__main__":
    main()
