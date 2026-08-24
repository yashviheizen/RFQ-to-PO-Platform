# Item Master: ERP Master-Data Model

**Date:** 2026-08-24
**Status:** Approved design — ready for implementation planning
**Source of truth:** `Product List (6).xlsx` (client-authored, 31 family sheets + index)

---

## 1. Problem

The prototype's Item Master is a flat catalogue: `{ code, name, category, hsnCode, unit, unitPrice, active }`, with codes typed by hand and a `category` field holding generic trade buckets (`Electrical`, `Mechanical`, `Instrumentation`). It does not model how the client actually sells.

The client sells **configurable instruments**. A product family (electromagnetic flowmeter) has a fixed menu of specification options; a released size (DN50) is a sellable finished good; a quotation picks one released size and configures it against the family's menu. None of that structure exists today.

This design introduces the three masters the client's own data already implies, and defines how they link.

## 2. What the source workbook contains

`Product List (6).xlsx` is the client's existing master data, maintained as a spreadsheet.

| Artefact | Maps to |
|---|---|
| `Sheet1` — 7 categories → 34 families | Item Group Master (two-level) |
| 31 per-family sheets | Decodification Master, one per family |
| `MODEL NO. \| FMIPL-EMFM-` row | Decodification-number prefix |
| ALL-CAPS header + coded option rows | A select field and its options |
| `ACCESSORIES` block | Add-ons / "optionals" |
| *(nothing)* | **Item Code Master — does not exist yet** |

Measured contents:

| | Count |
|---|---|
| Families indexed / master sheets authored | 34 / **31** |
| Total data rows | 2,407 |
| Coded options (`FT2 \| SS 316 - Default`) | **1,189** |
| Section and field headers | 493 |
| Plain input fields | 387 |
| Yes/No boolean fields | 93 |
| `Custom (Mention)` escape-hatch options | **222** (21 spellings) |
| `- Default` markers | 294 |
| Cross-field dependency rules (prose) | 29 |
| Families with an `ACCESSORIES` block | 13 of 31 |
| `MODEL NO.` prefix actually filled in | **2 of 31** |
| Flag-column values | 2,386 × `"Yes"` — no variation |
| Prices, sizes, or item codes | **none** |

### 2.1 The category → family index

| Category | Families |
|---|---|
| Flow Meters | Electromagnetic, Vortex, Digital oval gear, Turbine, Ultrasonic (Clamp-on / Portable / Insertion), Open Channel, Orifice plate with flange assembly (9) |
| Rotameters | Glass tube, Metal tube, Acrylic body, By-pass glass tube, Tiny glass tube\*, By-pass metal tube (6) |
| Level indicator | Tubular, Side-mounted magnetic, Top-mounted magnetic, Reflex gauge, Transparent gauge, Float & board (6) |
| Switches | Displacer type, Top mounted, Side mounted, Cable float\*, Conductivity\* (5) |
| Level transmitter | Ultrasonic, Radar, Hydrostatic (3) |
| Pressure transmitter | Differential, Smart, Miniature (3) |
| Sight glass | Double window side glass, Full view side glass (2) |

\* = indexed but **no master sheet authored**. See invariant R2 — these are a legitimate "group exists, master pending" state.

Sheet names carry typos (`flwometer`, `inidcator`, `Switche`, `LININIG`, `Acuracy`, `Drawinng`, `Viscocity`) that the importer normalises.

## 3. Current state in the codebase

Three overlapping specification models exist today. This design consolidates onto one.

| Existing | Location | Disposition |
|---|---|---|
| `Item.category: string` + `ITEM_CATEGORIES` | `types/index.ts:117`, `lib/labels.ts:196` | **Deleted.** Replaced by `itemGroupId` → `ItemCategory` |
| `TechnicalSpecs` (flat strings on `Item`) | `types/index.ts:99-111` | Replaced by master-resolved values |
| `ItemTechnical` (SO line block) | `types/index.ts:236-262` | Retained as the render/print shape; now fed from the master |
| `FieldSpec` / `FieldSection` / `REQUIREMENT_SECTIONS` | `lib/requirementFields.ts` | **Becomes the basis of `SpecRow`**; the hardcoded constant becomes seed data |
| `Domain` enum + `domainOf()` regex inference | `lib/requirementFields.ts:23`, `lib/requirementExtraction.ts:134` | Retained **only** for email-extracted lines with no catalogue match |
| `synthTechnicalSpecs()` fabricated defaults | `lib/technicalSpecs.ts:95` | Narrowed to the same unmatched-line fallback path |
| `decodificationNo` (fabricated `make + model`) | `types/index.ts:243`, `lib/technicalSpecs.ts:103` | Gains a real source: composed from selected option codes |
| `ItemLineEditor.onSelectItem` | `components/ui/ItemLineEditor.tsx:44` | The auto-load hook point (invariant R6) |

`labelBy` / `optionsBy` on `FieldSpec` become unnecessary. They exist only because one shared field list had to serve four `Domain` values; once each family owns its master, each master states its own labels and options directly.

## 4. The model

```ts
interface ItemCategory {
  id: string;
  name: string;              // 'Flow Meters'
  sortOrder: number;
}

interface ItemGroup {
  id: string;
  categoryId: string;
  name: string;              // 'Vortex flowmeter'
  prefix: string;            // 'VTFM'  — item-code series, unique
  modelPrefix: string;       // 'FMIPL-VTFM-' — decodification-number head
  nextSequence: number;      // next item-code serial
  decodificationMasterId: string | null;   // null = master not yet authored
  description?: string;
  active: boolean;
}

interface DecodificationMaster {
  id: string;
  itemGroupId: string;
  name: string;
  version: number;           // bumped on every edit; prior versions retained
  blocks: SpecBlock[];       // normally 1; Orifice plate has 2
  active: boolean;
}

interface SpecBlock {
  id: string;
  name: string;              // 'Orifice Plate' | 'ORF Flange Assembly'
  rows: SpecRow[];           // ordered, mirroring the sheet
}

type SpecRow =
  | { kind: 'section'; id: string; label: string }
  | { kind: 'field';   id: string; key: string; label: string;
      control: 'text' | 'boolean'; defaultValue?: string; note?: string }
  | { kind: 'select';  id: string; key: string; label: string;
      codePosition?: number; options: SpecOption[]; note?: string }
  | { kind: 'addons';  id: string; label: string; options: SpecOption[] };

interface SpecOption {
  code: string;              // 'FT2', 'PC1', 'FLP(AT)'
  label: string;             // 'SS 316'
  isDefault: boolean;
  requiresText?: boolean;    // 'Custom (Mention)' — user must supply free text
  note?: string;             // imported prose caveat, display-only
  priceDelta?: number;       // optional; unset on import
}

interface ItemCode {
  id: string;
  itemGroupId: string;              // required
  decodificationMasterId: string;   // required, denormalised tag (R4)
  code: string;                     // 'VTFM-0014' — system-generated, immutable
  size: string;                     // 'DN50' — the one product-defining attribute
  name: string;
  hsnCode: string;
  unit: string;
  unitPrice: number;
  active: boolean;
}
```

### 4.1 Row-kind classification on import

ALL-CAPS headers in the workbook are ambiguous — some group plain fields, some *are* a select field. The importer distinguishes by looking at the rows that follow:

- followed by short coded tokens (`FT1`, `PC2`, `CU`) → `kind: 'select'`
- followed by descriptive labels (`Tag No.`, `Service`) → `kind: 'section'`
- header text contains `ACCESSOR` → `kind: 'addons'`
- value is `Yes/No` → `kind: 'field'`, `control: 'boolean'`
- otherwise → `kind: 'field'`, `control: 'text'`, value becomes `defaultValue`

## 5. Why the item code is only group + size

This is the load-bearing decision. Electromagnetic flowmeter has 18 select fields:

```
FLOWTUBE MOC(3) × PROC CONN TYPE(5) × CONN MOC(4) × CONN STD(5) × COIL HOUSING(4)
× ELECTRODE(4) × EARTHING TYPE(2) × EARTHING MOC(4) × LINING(4) × ENCLOSURE(4)
× MOUNTING(2) × WIRING(2) × POWER(5) × OUTPUT(2) × COMMS(2) × GLAND MOC(3)
× CABLE ENTRY(3) × GLAND PROT(2)
= ~885,000,000 combinations, for one family
```

Configuration therefore cannot live on the item code. The only attribute that legitimately forks a finished-good code is **size**. Each master has exactly one job: **it is the menu, not the product.**

## 6. Three tiers of "who decides"

Classifying all 2,407 workbook rows by who supplies the value is what links the three masters:

| Tier | Workbook rows | Decided by | Varies per | Example |
|---|---|---|---|---|
| Master constant | `OTHER DETAILS` block | Master author | never | `Branding = Flowtech`, `Accuracy = ±0.5% FSD` |
| Product-defining | *(absent)* | Item-code release | product size | `size = DN50` |
| Order-specific | 1,189 options + `OPERATING CONDITIONS` | Quotation user | every line | `FLOWTUBE MOC = SS 316`, `Tag No.`, `Op. Press` |

The middle tier is empty in the workbook precisely because the Item Code Master does not exist yet — that is the gap this work fills. It also explains the size-driven prose rules (`Upto 200NB`, `Above 250NB`): size is the only tier-2 attribute that constrains the tier-3 menu.

## 7. Linkage invariants

| | Rule | Requirement served |
|---|---|---|
| R1 | `ItemGroup.prefix` unique; immutable once any item code exists | code-series integrity |
| R2 | An `ItemCode` cannot be created unless its group has an **active** master | "a new product family requires creation of an item group first" — a three-step gate: group → master → code |
| R3 | `code = prefix + (++nextSequence)`, zero-padded, system-generated, immutable, read-only in the UI | "group prefix plus the next sequential number… continues the VTFM series" |
| R4 | `ItemCode` stores **both** `itemGroupId` and `decodificationMasterId` | "every item code must be tagged with both" — denormalised so the tag is explicit and auditable, not inferred |
| R5 | `size` required; unique within a group | "every newly released product size requires its own item code" |
| R6 | Selecting an item code on a line resolves group → master and loads it automatically | "should automatically load its linked decodification master" |
| R7 | Lines store **selections only**; definitions live solely in the master | "quotation users choose or remove options without altering the master" |
| R8 | Master edits bump `version`; lines pin the version current at selection | sent documents never silently change |
| R9 | Deactivating a master blocks new item codes in that group; existing lines keep resolving | safe retirement |
| R10 | Re-pointing a group's master leaves existing item-code tags intact and flags the mismatch | audit trail over silent rewrite |

**On R4:** the master FK is stored on the item code, but **no version is pinned there**. Pinning at item-code level would freeze old sizes onto stale menus permanently. Version pinning happens at line level (R8), which gives immutability without staleness.

## 8. Quotation / Sales Order integration

Line-level storage:

```ts
interface LineDecodification {
  masterId: string;
  masterVersion: number;                 // pinned at selection (R8)
  values: Record<string, {               // keyed by SpecRow.key
    optionCode?: string;                 // for 'select'
    text?: string;                       // for 'field', or 'Custom (Mention)' input
  }>;
  addOns: string[];                      // selected SpecOption.code values
  composedModelNo: string;               // 'FMIPL-EMFM-TS1-F-C-F1-…'
}
// attaches as LineItem.decodification?: LineDecodification
```

**Two distinct identifiers** — conflating them would be the primary implementation error:

| | Item Code | Decodification / Model No. |
|---|---|---|
| Shape | `VTFM-0014` | `FMIPL-VTFM-FT2-PC1-PCS1-…` |
| Built from | group prefix + **serial** | group `modelPrefix` + **selected option codes** |
| Assigned when | item code is released (master data) | options are chosen (quotation line) |
| Varies per | product size | quotation line |

`nextSequence` is a serial, not a size: "continues the VTFM series" means the 14th vortex product, whatever its size.

**Composition:** `modelPrefix` + option codes of every `kind: 'select'` row carrying a `codePosition`, ordered by `codePosition`, then selected add-on codes. Rows without a `codePosition` are datasheet-only and contribute nothing.

**On selection (R6):** resolve group → master → render the menu with all 294 defaults pre-applied; the user adjusts, ticks accessories, and fills free text wherever `requiresText` is set.

**Draft refresh:** when a line's pinned `masterVersion` is behind the master's current version, show an explicit "master updated — refresh" affordance. Never re-resolve silently.

## 9. Import and seed strategy

A throwaway script parses all 31 sheets into seed TypeScript under `src/data/`. It must handle:

- **Column layout** — first block at columns B–E (`index | label | value | flag`); the Orifice sheet carries a second block at G–J.
- **Default extraction** — strip `- Default` (and variants `: Default`, `- Default in …`) from the label into `isDefault`.
- **Custom options** — normalise all 21 spellings of `Cust.(Mention)` / `Custom (Mention MOC)` to a single option with `requiresText: true`.
- **Code hygiene** — collapse inconsistent spacing (`EL 2`, `AC 1`, `CE 3`, `FS 3`) to canonical codes.
- **Prose notes** — retain the residual text of the 29 dependency rules as `note` on the option (display-only, see §11).
- **Missing prefixes** — 29 of 31 families have no `MODEL NO.` value; assign `modelPrefix` from the family name (`FMIPL-<ABBR>-`) and flag for client confirmation.
- **Missing masters** — the 3 indexed families with no sheet import as groups with `decodificationMasterId: null`.
- **Flag column** — **not modelled**. All 2,386 rows read `"Yes"`, so the column carries no information; importing it would add a field to every `SpecRow` that nothing reads and no user has ever set. If the client later starts using it to exclude rows from a datasheet, it is a one-field addition at that point.

The existing 25 mock items (`itm-01`…`itm-25` — bolts, gloves, cables, MCCBs) are **removed entirely**. The imported instrument catalogue replaces them; no `Commodity` category is created, and `ITEM_CATEGORIES` in `lib/labels.ts` is deleted along with `Item.category`.

Coupling to those 25 items is lighter than it appears, and only one binding is real:

| Consumer | Coupling | Effect of removal |
|---|---|---|
| `data/quotations.ts:46-47` | Builds lines from `item.code` / `item.name` programmatically | Self-healing — regenerates against the new catalogue |
| `data/salesOrders.ts` | **8 hardcoded** `itemId: 'itm-NN'` references | **Must be remapped** to new item-code ids |
| `lib/requirementExtraction.ts:233` `matchItem()` | Name-substring match against `ITEMS`, `?? null` fallback | Degrades gracefully; unmatched lines already fall through to `domainOf` |
| `pages/master/ItemMaster.tsx:374` | `EL-CB-063` as an input placeholder | Moot — the code field becomes system-generated and read-only |
| `lib/technicalSpecs.ts` `CATEGORY_DEFAULTS` | Keyed by the old trade categories | Dead for catalogue lines; retained only for the unmatched-line fallback (§3) |

**Concrete task:** remap the 8 `salesOrders.ts` item references onto imported item codes, choosing instrument families so the seeded sales orders still read plausibly.

`priceDelta` is left **unset on all 1,189 imported options**. The model supports add-on pricing; the client has not authored any, and none is invented.

## 10. Deferred

**Dependency rules (29, currently prose).** Imported as display-only `note` text on the affected option. Structuring them — option visibility filters, conditional defaults (`EARTHING MOC` has two: `ER2` if an earthing ring is selected, else `ER3`), derived values (`Same as Electrode MOC`) — is deliberately out of scope for this pass. The structure above does not depend on it: the ~8 size-driven rules become enforceable later at no structural cost, because the item code already carries `size`.

## 11. Out of scope

- Backend or database persistence (this remains a frontend prototype with in-memory seed data).
- A rule-authoring UI for the master editor.
- Any migration path for *real* historical documents. `LineItem` already denormalises `itemCode`, so in a production system old documents would keep the codes they were created with. Only the **seeded** sales orders are remapped here (§9), because this is a prototype whose seed data should demonstrate the new model rather than preserve the old one.
- Multi-currency or price-list logic.
