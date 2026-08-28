// ---------- Roles & Permissions ----------
// Legacy scope archetype — drives office-visibility and approval gating across
// the app (super_admin sees all offices; office_admin can approve; the rest are
// office-scoped operators). Derived from the assigned RoleDefinition's baseRole,
// never edited directly.
export type Role = 'super_admin' | 'office_admin' | 'sales_user' | 'management_viewer';

// Role categories. 'Stakeholder' is a CATEGORY grouping the operational roles —
// it is never itself a selectable role.
export type RoleCategory = 'admin' | 'stakeholder';

// A managed role — the unit Super Admin creates, copies, renames and edits in
// Administration → Role Management. System roles are the seeded defaults; the
// system Super Admin role can never be deleted.
export interface RoleDefinition {
  id: string;
  name: string;
  category: RoleCategory;
  description: string;
  system: boolean; // seeded default role
  baseRole: Role; // legacy scope archetype (office visibility / approval gates)
  featurePermissions: FeaturePermissions; // the role's editable default template
  copiedFrom?: string; // role id this was copied from (custom roles)
}

export type ModuleKey =
  | 'dashboard'
  | 'item_master'
  | 'item_group_master'
  | 'decodification_master'
  | 'product_limitations'
  | 'party_master'
  | 'employee_master'
  | 'role_management'
  | 'email_management'
  | 'office_master'
  | 'hsn_master'
  | 'tc_master'
  | 'quotations'
  | 'sales_orders'
  | 'erp_handoff'
  | 'mis_reports';

export type ActionKey = 'view' | 'create' | 'edit' | 'delete' | 'download';

export type PermissionMatrix = Record<ModuleKey, Record<ActionKey, boolean>>;

// Granular, section-level permissions edited in Employee Master (the single
// source of truth for what an employee can do). Keyed by section key -> action
// key -> enabled. The coarse PermissionMatrix and InboxPermissions are DERIVED
// from this on save so existing sidebar / route / action gating keeps working
// unchanged. Sales Office Master never edits these — it only assigns offices.
export type FeaturePermissions = Record<string, Record<string, boolean>>;

// ---------- Sales Office ----------
export interface SalesOffice {
  id: string;
  name: string;
  code: string;
  zone: string; // zone / region, e.g. "West Zone"
  address: string;
  city: string;
  state: string;
  phone: string; // office contact number
  email: string; // office contact email
  active: boolean;
}

// ---------- Connected mailboxes ----------
// The sales-office inboxes the platform actually collects mail from. This is a
// SEPARATE record from SalesOffice.email: the office's contact address is what
// the company prints on a quotation, while a mailbox is a live connection the
// Global Inbox polls. One office can carry several (a general sales address and
// a projects address), and a mailbox can be switched off without touching the
// office it belongs to.
export type MailboxProvider = 'gmail' | 'outlook' | 'imap';

export interface MailboxConnection {
  id: string;
  /** The address mail lands in — matches InboxEmail.recipient. */
  address: string;
  /** What it is for, e.g. "Mumbai — Sales". */
  label: string;
  /** Owning sales office; '' for a company-wide address such as sales@. */
  officeId: string;
  provider: MailboxProvider;
  /**
   * Off means the platform stops collecting from this address. Mail already
   * pulled in stays in the Global Inbox — deactivating a mailbox is not a
   * deletion of its history.
   */
  active: boolean;
  /** ISO datetime of the last successful poll. */
  lastSyncAt: string;
  /** Who connected it, and when. */
  connectedBy: string;
  connectedAt: string; // ISO date
  notes?: string;
}

// ---------- Users / Employees ----------
// A record of an office transfer, preserved so the employee's movement history
// is auditable in the prototype.
export interface TransferRecord {
  id: string;
  fromOfficeId: string;
  toOfficeId: string;
  date: string; // ISO date the transfer happened
  by: string; // who performed the transfer
}

export interface User {
  id: string;
  employeeCode: string; // unique Employee Code / User ID
  fullName: string;
  email: string; // WORK EMAIL — the unique login identity (no username/password)
  phone: string;
  department?: string;
  designation?: string;
  reportingManager?: string; // reporting manager's user id (optional)
  roleId: string; // assigned RoleDefinition id
  role: Role; // legacy scope archetype, derived from the role definition
  officeId: string; // '' when the employee has no office assigned
  assignmentDate?: string; // ISO date the current office was assigned
  transferHistory?: TransferRecord[];
  active: boolean;
  permissions: PermissionMatrix;
  inboxPermissions: InboxPermissions;
  featurePermissions: FeaturePermissions;
}

// ---------- Masters ----------
export interface TechnicalSpecs {
  make?: string;
  product?: string;
  model?: string;
  decodification?: string;
  operatingPressure?: string;
  operatingTemperature?: string;
  lineSize?: string;
  dimensions?: string;
  deliverySchedule?: string;
  expectedArrival?: string;
  documentsRequired?: string;
  mocConnection?: string;
  accessories?: string;
  otherDetails?: string;
}

// ---------- Item master data model ----------
// Three linked masters. ItemGroup is the product family and owns the code
// series; DecodificationMaster is the menu of configurable options shared by
// every size in that family; ItemCode is one released, sellable size.

export interface ItemCategory {
  id: string;
  name: string;
  sortOrder: number;
}

/**
 * What distinguishes one finished-good code from another inside a family.
 * Usually line size — but the workbook catalogues a pressure transmitter by
 * PRESSURE RANGE TYPE, a metal tube rotameter by F/F LENGTH and a displacer
 * switch by NO. OF SET POINTS. Only DN, NB and THREAD measure a bore, so
 * nominal-bore comparison applies to 'size' and nothing else.
 */
export type VariantKind = 'size' | 'length' | 'range' | 'count' | 'other';

export interface VariantAxis {
  /** Named as the family names it — 'Line Size', 'Sensor Range'. */
  label: string;
  kind: VariantKind;
  /**
   * Key of the select row in this group's master that enumerates the axis.
   * Binding to one means codes are released from the datasheet's own options
   * and the line's selection is pinned by the code. Only a coded option group
   * qualifies: a free-text operating condition states the customer's duty and
   * must never pick an item code.
   */
  masterKey?: string;
  /** Only meaningful when kind is 'size'. */
  sizeStandard?: SizeStandard;
}

export interface ItemGroup {
  id: string;
  categoryId: string;
  name: string;
  prefix: string; // 'VTFM' — item-code series, unique across groups
  modelPrefix: string; // 'FMIPL-VTFM-' — head of the decodification number
  nextSequence: number;
  decodificationMasterId: string | null; // null = master not yet authored
  /** Chosen when the group is created; every code under it is stamped on it. */
  variantAxis: VariantAxis;
  description?: string;
  // Some products are quoted as a pair on one customer line — an orifice plate
  // with its matching flange assembly. The companion is master data, not a
  // special case in the line editor.
  companionGroupId?: string;
  companionLabel?: string; // 'Flange assembly' — what to call it on the line
  matchSizeWithCompanion?: boolean;
  /**
   * Sold only alongside its companion, never as a quotation line of its own —
   * an ORF flange assembly accompanies an orifice plate.
   */
  isCompanionOnly?: boolean;
  active: boolean;
}

/**
 * Whether the part an option group describes touches the process medium — the
 * liquid, gas or slurry the instrument measures. A flowtube lining does and a
 * cable gland does not, and only the ones that do decide whether a material
 * survives the service.
 *
 * The trade calls these "wetted parts", and the datasheets this reads still say
 * so — WETTED PARTS MOC is a row label, and a field customers write themselves.
 * The classification is named for what it means instead, since "wetted" reads
 * as jargon on screen. "Process" rather than bare "contact" because three of
 * these families are level switches, where CONTACT TYPE means something else
 * entirely.
 */
export type ProcessContact = 'process_contact' | 'non_process_contact';

/**
 * How a material behaves in service. Coarse on purpose — enough to warn a
 * quotation user that mild steel is about to be quoted into an acid line,
 * not to replace a materials engineer's judgement.
 */
export type MaterialTrait =
  | 'corrosion_prone' // MS, CS — rusts in wet or aggressive service
  | 'chloride_sensitive' // SS 304 — pits in chlorides and seawater
  | 'corrosion_resistant' // SS 316 / 316L
  | 'chemically_inert' // PTFE, PFA, PVDF, Hastelloy, Tantalum, lined
  | 'temperature_limited' // PP, PVC, acrylic, ABS — soften early
  | 'brittle'; // glass

/**
 * What choosing an option over the standard one adds to a line's unit price.
 * Percent scales with the base, which is what a material upgrade does — SS 316
 * costs more on a DN300 body than a DN50 one. An amount is flat, which is what
 * a junction box, a drain-valve kit or a test certificate actually is. Offering
 * only percent would have people back-computing one to hit a rupee figure they
 * already know, and it would be wrong at the next size.
 */
export interface PriceAdjust {
  mode: 'percent' | 'amount';
  value: number; // 12 → +12% of base; 8500 → +₹8,500
  note?: string; // why, carried through to the line's breakdown
}

export interface SpecOption {
  code: string; // 'FT2', 'PC1', 'FLP(AT)'
  label: string; // 'SS 316'
  isDefault: boolean;
  requiresText?: boolean; // 'Custom (Mention)' — user must supply free text
  note?: string; // imported prose caveat, display-only
  /** Service behaviour, used to flag an unsuitable pick on a quotation line. */
  traits?: MaterialTrait[];
  /** Charged only where a line departs from the item code's own build. */
  priceAdjust?: PriceAdjust; // unset on import
}

// A physical thing supplied WITH the item — a flange set, a gasket kit, a
// junction box. Unlike a SpecOption (which describes the item itself) a
// component has a quantity, and `rows` carries the attributes the datasheet
// spells out for it ('Drain Valve Size', 'Drain Valve MOC').
export interface ComponentOption {
  code: string;
  label: string;
  isDefault: boolean;
  quantity?: number;
  unit?: string;
  rows?: SpecRow[];
  note?: string;
  /** Charged per unit supplied, so two flanges cost twice one. */
  priceAdjust?: PriceAdjust;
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
      /** Set on groups that describe a physical part, unset on electricals. */
      processContact?: ProcessContact;
      note?: string;
    }
  | {
      kind: 'components';
      id: string;
      label: string;
      options: ComponentOption[];
      note?: string;
    };

export interface SpecBlock {
  id: string;
  name: string; // 'Orifice Plate' | 'ORF Flange Assembly'
  rows: SpecRow[];
}

/**
 * A conditional default: when one option is chosen, another field's default
 * follows. An MS cage takes an acrylic scale; SS or PP takes an engraved one.
 * Applied only while the user has not overridden the target themselves — a
 * client-specified value always wins.
 */
export interface SpecRule {
  id: string;
  whenKey: string; // the driving field's key
  whenOptionCodes: string[]; // any of these selections trigger it
  thenKey: string; // the field whose default follows
  thenOptionCode: string;
  note?: string; // why, shown to the quotation user
}

export interface DecodificationMaster {
  id: string;
  itemGroupId: string;
  name: string;
  version: number;
  blocks: SpecBlock[];
  /** Conditional defaults across this master's fields. */
  rules?: SpecRule[];
  active: boolean;
}

/** How a size label is written. Only DN, NB and THREAD measure a bore. */
export type SizeStandard = 'DN' | 'NB' | 'THREAD' | 'LENGTH' | 'OTHER';

/**
 * Whether a code is sellable on its own. Quotations select finished goods;
 * semi-finished codes are inputs to them. The review flagged small orifice
 * plates as wrongly semi-finished in the ERP, so this has to be recordable
 * and correctable rather than implied.
 */
export type GoodsType = 'finished' | 'semi_finished';

export interface ItemCode {
  id: string;
  itemGroupId: string;
  decodificationMasterId: string;
  code: string; // 'VTFM-0014' — system-generated, immutable
  /** This code's position on its group's axis — 'DN50', '0 to 50 Bar', '3 Nos.'. */
  variantValue: string;
  goodsType: GoodsType;
  /**
   * What this released code standardises on, where it differs from the
   * datasheet default — option-group key to option code. A finished good is a
   * configured product, not just a size: two codes in the same family can be
   * built to different standard materials. Groups left out follow the master.
   */
  defaults?: Record<string, string>;
  /** Composed from the group name and the variant; overridable. */
  name: string;
  /**
   * The HSN Master record this item classifies under. Many items share one
   * record — that is the point of the link. Optional because codes seeded or
   * bulk-pasted before the link existed carry only `hsnCode`; resolve through
   * `hsnForItem`, which falls back to matching that number.
   */
  hsnId?: string;
  /** HSN/SAC number, denormalised from the linked record so document lines and
   * exports keep reading one field. */
  hsnCode: string;
  unit: string;
  unitPrice: number;
  active: boolean;
}

// ---------- Product Limitation & Restriction ----------
// The authoritative source for product suitability, substitution and rejection
// — deliberately NOT the catalogue, which may be out of date. Maintained here
// rather than in PDFs so it can be updated, retired and linked to the group or
// item code it constrains.
export type LimitationKind =
  | 'limitation'
  | 'restriction'
  | 'recommendation'
  | 'not_suitable'
  | 'installation';

/**
 * How to read minValue/maxValue/textValue. `max_only` is an upper bound with no
 * stated floor, distinct from `lte` on a parameter that has one; `categorical`
 * and `fixed` carry their bound in textValue.
 */
export type LimitOperator =
  | 'gte'
  | 'gt'
  | 'lte'
  | 'lt'
  | 'range'
  | 'max_only'
  | 'fixed'
  | 'categorical'
  | 'unspecified';

export interface ProductLimitation {
  id: string;
  // Exactly one target. This replaces { scope, targetId }, where the two could
  // disagree and nothing caught it.
  itemGroupId?: string;
  itemCodeId?: string;
  kind: LimitationKind;
  title: string;
  detail: string;
  /** The parameter it constrains — 'Operating temperature', 'Flow range'. */
  parameter?: string;
  /**
   * The condition the limit applies under — a phase ('Liquid'), a construction
   * ('PTFE-Lined'), a flow band ('WE < 10,000 LPH'). Free text: the guide's
   * qualifiers are not a closed set.
   */
  qualifier?: string;
  operator?: LimitOperator;
  minValue?: number;
  maxValue?: number;
  /** The bound when it is not a number — 'VERTICAL ONLY', 'FIXED at 300 mm'. */
  textValue?: string;
  unit?: string;
  /** What to offer instead when this rules a product out. */
  suggestedAlternative?: string;
  /** Supporting document, held by name in the prototype. */
  documentName?: string;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
}

// ---------- Flow sizing ----------
// The flow-range tables the limitation guide defers to for "is this size right
// for the duty". One row per publishable size band; a size may appear more than
// once per group, so there is no natural key beyond the authored order.
export type FlowUnit = 'm3_hr' | 'lpm' | 'lph' | 'kg_hr';
export type Phase = 'liquid' | 'gas' | 'steam' | 'solid';

export interface FlowSizingRange {
  id: string;
  itemGroupId: string;
  phase?: Phase;
  /** 'SS 316 Float', 'PTFE-Lined' — which construction this band belongs to. */
  variant?: string;
  sizeLabel: string;
  /** Parsed out of sizeLabel for ordering; null when the label is not a bore. */
  sizeNominalMm?: number;
  connectionType?: string;
  bodyDia?: string;
  /** The steam tables band by pressure — 'Pressure', 2 (barg). */
  conditionLabel?: string;
  conditionValue?: number;
  minFlow: number;
  maxFlow: number;
  flowUnit: FlowUnit;
  // Canonical volumetric, for comparing bands across units. Absent on steam
  // rows: kg/h is a mass flow and needs the density below to convert.
  minM3h?: number;
  maxM3h?: number;
  temperatureC?: number;
  densityKgM3?: number;
  /** Authored order within the group, across all of its source tables. */
  seq: number;
  note?: string;
}

// What a quotation/SO line stores. Definitions live in the master; the line
// keeps only selections plus the version they were made against.
export interface SpecValue {
  optionCode?: string;
  text?: string;
}

// One component selected on a line, with its quantity and its own attribute
// selections (resolved against the component item's master, when it has one).
export interface LineComponent {
  code: string;
  quantity: number;
  values: Record<string, SpecValue>;
}

export interface LineDecodification {
  masterId: string;
  masterVersion: number;
  values: Record<string, SpecValue>;
  components: LineComponent[];
  composedModelNo: string;
}

export interface Party {
  id: string;
  code: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  billingAddress: string;
  shippingAddress: string;
  gstin: string;
  sector: string;
  officeId: string;
  active: boolean;
}

/**
 * Excise register a good is accounted in. Legacy central-excise bookkeeping the
 * ERP still carries alongside GST; most GST-era records sit at Not Applicable,
 * which is a real selectable value here rather than an empty field.
 */
export type ExciseRegister =
  | 'not_applicable'
  | 'rg23a_part_i'
  | 'rg23a_part_ii'
  | 'rg23c_part_i'
  | 'rg23c_part_ii'
  | 'rg1'
  | 'dsa';

/**
 * One HSN/SAC classification and everything the finance side hangs off it: the
 * component tax rates and the GL account each posts to.
 *
 * Deliberately ONE record per HSN/SAC number, shared by every item that
 * classifies under it — an 8536 rate change is edited here once, not re-keyed
 * against each of the products carrying it. Item Master therefore stores a
 * reference (`ItemCode.hsnId`), never its own copy of the rates.
 *
 * GL accounts are plain strings on purpose: this prototype has no GL Account
 * Master to point at, and inventing one would imply a chart of accounts nobody
 * has agreed. They are searchable text that carries the account as the ERP
 * shows it.
 */
export interface Hsn {
  id: string;
  /** The ERP's own short key for the record — shown as "Code" in the list. */
  internalCode: string;
  /** HSN/SAC No. — the statutory number. Unique across the master. */
  code: string;
  description: string;
  /** Revenue GL the sale of goods under this classification posts to. */
  glAccount: string;
  cgstPct: number;
  cgstGl: string;
  sgstPct: number;
  sgstGl: string;
  igstPct: number;
  igstGl: string;
  cessPct: number;
  cessGl: string;
  exciseRegister: ExciseRegister;
  active: boolean;
}

export type TCDocument = 'quotation' | 'sales_order' | 'both';

export interface TermCondition {
  id: string;
  title: string;
  category: string;
  description: string;
  applicableTo: TCDocument;
  isDefault: boolean;
  active: boolean;
}

// ---------- Commercial Terms (T&C Master) ----------
// Structured commercial defaults edited in T&C Master and used as the single
// source of truth for the Create SO → Commercial Terms section.
export interface DeliveryOption {
  id: string;
  name: string;
  active: boolean;
  isDefault: boolean;
}

// Four percentage buckets — must total exactly 100%.
export interface PaymentTerms {
  advance: number;
  beforeDispatch: number;
  creditDays: number;
  afterInstall: number;
}

export interface CommercialTerms {
  packingPct: number; // % of order value, 0–100
  warrantyYears: number; // > 0
  deliveryOptions: DeliveryOption[];
  payment: PaymentTerms;
}

// ---------- Quotations ----------
// Business status — NOT a send state.
export type QuotationStatus = 'open' | 'closed' | 'received';
export type QuotationStage =
  | 'no_followup'
  | 'budgetary'
  | 'negotiation'
  | 'finalised';
export type QuotationWorkState = 'pending_send' | 'needs_revision' | 'sent';

// Delivery / send lifecycle — tracked independently of Status and Stage.
export type QuotationDeliveryState =
  | 'not_sent'
  | 'draft_ready'
  | 'awaiting_approval'
  | 'sent'
  | 'sent_externally'
  | 'send_failed';

/** One charge on a line, traced back to the option that caused it. */
export interface PriceAdjustment {
  key: string; // option-group key, or the component's code
  label: string; // 'Wetted Material'
  detail: string; // 'SS 316L', 'Matching Flanges × 2'
  mode: PriceAdjust['mode'];
  value: number; // as authored, already scaled by component quantity
  amount: number; // what it contributes to the unit price, in rupees
  note?: string;
}

/**
 * How a line's configured price was arrived at. Percentages are additive —
 * base × (1 + Σ%) + Σamounts — so the total reads as the sum of the list above
 * it. Compounding would drift above what anyone reading the options expects.
 */
export interface LinePricing {
  base: number; // the item code's list price, at its own released build
  adjustments: PriceAdjustment[];
  percentTotal: number;
  amountTotal: number;
  suggested: number;
}

export interface LineItem {
  id: string;
  itemId: string;
  itemCode: string;
  description: string;
  hsnCode: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPct: number;
  taxPct: number;
  // How the configured price was arrived at. A snapshot, not recomputed on
  // read: the master can move under a quotation that has already gone out.
  pricing?: LinePricing;
  // A price typed by hand. The suggestion stops tracking the configuration —
  // the same rule the option rules already follow, that a value someone set
  // themselves is never silently rewritten.
  priceOverridden?: boolean;
  // Optional Item Master name (distinct from the free-text description). Older
  // records omit it — the resolver falls back to the catalogue item / description.
  itemName?: string;
  // Per-item technical block and delivery schedule for the Sales Order
  // Acknowledgement. Both optional; the resolver synthesises/derives when absent
  // so every display surface has a complete block to show.
  technical?: ItemTechnical;
  schedule?: DeliveryScheduleRow[];
  // Selections made against the item code's decodification master, plus the
  // master version they were made against. Absent on free-text lines.
  decodification?: LineDecodification;
  // The second item code on this line — e.g. the ORF flange assembly quoted
  // with an orifice plate. Sizes must match when the group demands it.
  companionItemId?: string;
  companionItemCode?: string;
  companionName?: string;
}

// A reusable label→value row (technical specs, documents required, accessories,
// other details). `id` is only needed while editing.
export interface SoKeyValue {
  id?: string;
  label: string;
  value: string;
}

// Per-item technical & specification block on the Sales Order Acknowledgement.
// Fixed optional attributes plus reusable key→value lists. Only non-empty
// fields are ever displayed. Defaults derive from the Item Master.
export interface ItemTechnical {
  make?: string;
  product?: string;
  service?: string; // service / application
  operatingPressure?: string;
  operatingTemperature?: string;
  density?: string;
  decodificationNo?: string;
  modelNo?: string;
  lineSize?: string;
  cToC?: string; // C-to-C height / dimensions
  wettedPartsMOC?: string;
  processConnectionType?: string;
  processConnectionMOC?: string;
  processConnectionStd?: string;
  cagingType?: string;
  cageMOC?: string;
  scaleMOC?: string;
  glandMOC?: string;
  floatType?: string; // float / flat type
  flangeType?: string;
  valveBodyMOC?: string;
  specs?: SoKeyValue[]; // reusable technical specification rows
  documents?: SoKeyValue[]; // documents required (drawing / datasheet / TPI …)
  accessories?: SoKeyValue[];
  otherDetails?: SoKeyValue[];
}

// One delivery-schedule row for an item. Pending = scheduled − already delivered
// (in the prototype we treat everything as pending).
export interface DeliveryScheduleRow {
  id: string;
  scheduleNo: number;
  deliveryDate?: string;
  expectedArrivalDate?: string;
  scheduledQty: number;
  pendingQty?: number;
}

// Structured buyer / consignee block. `name` is the M/S. display name. Older
// records only store the flat billing/shipping address strings — the resolver
// derives this block from the Party Master + those strings when absent.
export interface SoPartyDetails {
  name?: string;
  code?: string;
  address: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  phone?: string;
  email?: string;
  gstin?: string;
}

// Kind Attention contact captured on the Sales Order.
export interface SoContact {
  name?: string;
  phone?: string;
  email?: string;
}

// Salesperson block — derived from the Sales Office Master + owner when absent.
export interface SoSalesperson {
  name: string;
  phone?: string;
  email?: string;
  officeId: string;
  owner: string;
}

export interface RevisionRecord {
  id: string;
  version: number;
  date: string;
  reason: string;
  by: string;
}

// A customer-requested change captured from the revision email and surfaced as
// an old → new comparison in the Quote Generator. `field`/`itemProposed` let the
// generator apply the proposed value to the editable line when applicable.
export type RequestedChangeType =
  | 'unit_price'
  | 'quantity'
  | 'delivery'
  | 'payment'
  | 'warranty'
  | 'catalogue_item'
  | 'add_item'
  | 'remove_item';

export interface RequestedChange {
  id: string;
  type: RequestedChangeType;
  label: string; // e.g. "Unit price — EM Flowmeter DN50"
  oldValue: string; // display string, e.g. "₹95,000"
  newValue: string; // display string, e.g. "₹86,000"
  itemId?: string; // links to a line item when the change is line-level
  field?: 'unitPrice' | 'quantity'; // which line field the proposal edits
  itemProposed?: number; // proposed numeric value for `field`
}

// An immutable point-in-time version of a quotation. The previous version is
// never overwritten — a revised quote is saved as a NEW version on send.
export interface QuoteVersion {
  id: string;
  label: string; // 'V1', 'V2'…
  version: number;
  createdAt: string; // ISO datetime
  by: string;
  value: number;
  items: LineItem[];
  // The commercial terms this version quoted. Optional because the earliest
  // records only versioned the lines — a reader falls back to the quotation's
  // own terms when a version does not carry its own.
  paymentTerms?: string;
  deliveryTerms?: string;
  warranty?: string;
  packingCharges?: number;
  otherTerms?: string;
  note?: string;
  sent?: boolean;
  sentAt?: string;
}

export interface ActivityEvent {
  id: string;
  date: string;
  actor: string;
  action: string;
  detail?: string;
}

export interface Quotation {
  id: string;
  number: string;
  /** Source inquiry retained on the quotation, including manually-recorded verbal enquiries. */
  inquiryId?: string;
  sourceInquiryEmailId?: string;
  inquiryNo?: string;
  inquirySource?: 'email' | 'verbal';
  inquirySummary?: string;
  partyId: string;
  customerName: string;
  customerCode: string;
  officeId: string;
  owner: string;
  status: QuotationStatus;
  stage: QuotationStage;
  workState: QuotationWorkState;
  deliveryState: QuotationDeliveryState;
  sentAt?: string;
  sentBy?: string;
  sendChannel?: string; // for externally-sent quotations
  sendNote?: string;
  sendFailureReason?: string;
  value: number;
  quoteDate: string;
  reviewDate: string;
  createdDate: string;
  lastUpdated: string;
  revisionReason?: string;
  revisionRequestedDate?: string;
  items: LineItem[];
  paymentTerms: string;
  deliveryTerms: string;
  warranty: string;
  packingCharges: number;
  // Free-text commercial conditions beyond the named terms above (validity,
  // freight, inspection…). Optional — most quotations quote the standard set.
  otherTerms?: string;
  revisions: RevisionRecord[];
  // Immutable version history — populated when a revised quote is sent so the
  // previous version is preserved (List of Quotations shows the latest).
  quoteVersions?: QuoteVersion[];
  activity: ActivityEvent[];
}

// ---------- Sales Orders ----------
export type SOStatus = 'draft' | 'so_sent' | 'revision_required' | 'finalised';

// Sales Order revision lifecycle — sub-workflow while an SO is being corrected.
export type RevisionState =
  | 'revision_required'
  | 'draft_in_progress'
  | 'awaiting_approval'
  | 'revision_approved'
  | 'revised_sent';

// The editable Sales Order fields captured as a comparable version.
export interface SORevisionSnapshot {
  items: LineItem[];
  paymentTerms: string;
  deliveryTerms: string;
  deliveryDate: string;
  billingAddress: string;
  shippingAddress: string;
}

// An immutable point-in-time version in the revision history.
export interface SORevisionVersion {
  id: string;
  label: string; // 'Original', 'Rev 1', 'Rev 2'…
  version: number; // 0 = original
  createdAt: string; // ISO datetime
  by: string;
  reason: string;
  notes?: string;
  snapshot: SORevisionSnapshot;
}
// A PO is either reconciled against its quotation or it is not — there is no
// third thing to report on a list. Every intermediate the workflow passes
// through (comparison not yet run, updated PO requested, corrected quote sent,
// manual review pending) is a step INSIDE "not yet verified", tracked per field
// on FieldResolution below, and shows on the record as Mismatch Found until
// every field resolves. Two states is what the list screen filters on and what
// SO generation gates on.
export type VerificationStatus = 'mismatch' | 'verified';

// Per-field resolution state in the PO vs Quote comparison. A field counts as
// resolved (and lets Sales Order generation proceed) only when it originally
// matched automatically, or corrected PO/quotation data was received & accepted.
export type FieldResolution =
  | 'pending' // comparison not yet generated
  | 'matched' // auto-matched → resolved
  | 'mismatch' // needs a resolution path chosen
  | 'pending_review' // flagged for manual review
  | 'awaiting_po' // Request Updated PO sent to customer
  | 'awaiting_quote' // Updated Quote sent to customer
  | 'resolved'; // updated data received & accepted

export interface VerificationField {
  key: string;
  label: string;
  quoteValue: string;
  poValue: string;
  match: boolean; // original automatic comparison result
  resolution?: FieldResolution; // working state (defaults derived from `match`)
}

// ---------- ERP Handoff ----------
// A final, approved Sales Order enters the ERP Handoff queue when it is
// generated from Global Inbox or created via Create SO Manually.
//
// Entering the queue is NOT the same as reaching the ERP. Sending the Sales
// Order to the customer is an email event; keying it into the ERP is a person
// doing a second, separate job. So a record arrives as Pending and only turns
// Submitted when someone explicitly submits it from the ERP Handoff screen:
//
//   pending   : queued — the SO has gone out by email but is not in the ERP yet
//   submitted : handed to the ERP, stamped with who did it and when
//
// No real ERP is called — this records the operational handoff step only. A
// single record is kept per SO (approved revisions update it in place, never
// duplicate it) and a revision drops it back to Pending, because what the ERP
// holds is now the superseded version.
export type ErpHandoffState = 'pending' | 'submitted';

// Which flow pushed the Sales Order into the ERP Handoff queue.
export type ErpHandoffSource = 'po_verification' | 'manual';

export interface ErpHandoff {
  state: ErpHandoffState;
  source: ErpHandoffSource; // Global Inbox generation vs Create SO Manually
  queuedAt: string; // ISO datetime the SO entered the ERP Handoff queue
  queuedBy: string;
  // Set ONLY by the explicit Submit to ERP action — undefined while Pending.
  submittedAt?: string;
  submittedBy?: string;
  updatedAt: string; // ISO datetime of the latest change to this handoff record
  revisionNumber?: number; // SO revision reflected here (mirrors SalesOrder.revisionNumber)
  reference?: string; // ERP reference / handoff note
}

// How the customer PO reached us — drives the required proof on Create SO.
export type PoProofType = 'uploaded' | 'phone_call' | 'message';

export interface SalesOrder {
  id: string;
  number: string;
  poNumber: string;
  poDate: string;
  quotationId?: string;
  quotationNumber?: string;
  partyId: string;
  customerName: string;
  customerCode: string;
  officeId: string;
  owner: string;
  value: number;
  poValue: number;
  quoteValue: number;
  status: SOStatus;
  verificationStatus: VerificationStatus;
  receivedDate: string;
  // ISO datetime the customer PO email arrived — drives the system-generated
  // 24h PO vs Quote Verification SLA (due = poReceivedAt + 24h).
  poReceivedAt?: string;
  createdDate: string;
  deliveryDate: string;
  billingAddress: string;
  shippingAddress: string;
  revisionReason?: string;
  revisionRequestedDate?: string;
  // ISO datetime the revision request arrived — drives the system-generated
  // 24h Sales Order Revision SLA (due = revisionRequestedAt + 24h).
  revisionRequestedAt?: string;
  revisionRequestedBy?: string;
  // Revision workflow
  revisionState?: RevisionState;
  revisionNumber: number; // latest applied revision number (0 = original)
  revisionOwner?: string;
  // How a Sales Order revision REQUEST was dispositioned when the owner did not
  // issue a minor revised SO. 'no_revision' closes the request leaving the SO
  // unchanged; 'quote_revision' escalates to a quotation revision + updated-PO
  // cycle. Recorded for audit and to render a resolved state in the workspace.
  revisionResolution?: {
    kind: 'no_revision' | 'quote_revision';
    note?: string;
    by: string;
    at: string; // ISO datetime
  };
  // PO vs Quote verification — the review date manually set when an updated PO
  // or updated quote email is sent, and who/when the SO was finally verified.
  reviewDate?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  soGenerated?: boolean;
  // Timestamp the latest sent Sales Order version was successfully dispatched.
  // For revised SOs this is the sent time of the latest sent revision. Undefined
  // until the order has actually been sent (drafts / revision-required).
  sentAt?: string;
  revisionNotes?: string;
  // Manufacturing-contact resolution — the simplified revision outcome. Set once
  // the manufacturing team is confirmed informed of the SO changes. Deliberately
  // minimal so a future "Send Revised SO" action can extend it without rework.
  mfgContact?: {
    contactPerson: string;
    notes?: string;
    confirmedBy: string;
    confirmedAt: string; // ISO datetime
  };
  // ERP Handoff — set once the SO is created via the manual flow and pushed to
  // the ERP Handoff queue. Absent for legacy / non-handoff sales orders.
  erpHandoff?: ErpHandoff;
  // Extended client details captured on manual creation (optional; older seed
  // records omit these). Billing/shipping addresses live above.
  customerPhone?: string;
  customerEmail?: string;
  pincode?: string;
  kindAttentionName?: string;
  kindAttentionEmail?: string;
  officeAdmin?: string;
  // Customer-PO provenance captured on manual creation.
  poProofType?: PoProofType;
  poProofNotes?: string;
  // Structured commercial-terms snapshot captured at creation (optional; older
  // seed / PO-verified records store only the flattened `paymentTerms` string).
  // When present the View drawer renders exact per-bucket payment percentages.
  commercials?: {
    packingPct: number;
    payment: PaymentTerms;
    creditDays: number;
  };
  // ---- Shared Sales Order Acknowledgement structured sections (all optional
  // for backward compatibility; the resolver in lib/salesOrder derives these
  // from the flat fields + masters when absent, so every screen shows the same
  // complete document regardless of how the record was created). ----
  buyer?: SoPartyDetails;
  consignee?: SoPartyDetails;
  consigneeSameAsBuyer?: boolean;
  kindAttention?: SoContact;
  salesperson?: SoSalesperson;
  // Expanded commercial terms (beyond the flat paymentTerms/deliveryTerms).
  deliveryTimeline?: string;
  expectedDeliveryDate?: string;
  freight?: string;
  inspection?: string;
  additionalTerms?: string;
  revisionDraft?: SORevisionSnapshot; // working edits before approval/send
  revisionPreviewed?: boolean;
  versions: SORevisionVersion[]; // [Original, Rev 1, …] — original never overwritten
  items: LineItem[];
  paymentTerms: string;
  deliveryTerms: string;
  warranty: string;
  packingCharges: number;
  internalNotes: { id: string; date: string; author: string; text: string }[];
  activity: ActivityEvent[];
  verificationFields: VerificationField[];
}

// ---------- Global Inbox ----------
export type EmailClassification =
  | 'inquiry'
  | 'quotation_revision'
  | 'purchase_order'
  | 'so_query'
  | 'finance_other'
  | 'unclassified';

export type FieldConfidence = 'high' | 'medium' | 'low' | 'missing';

export type InboxAction =
  | 'view'
  | 'classify'
  | 'edit_extraction'
  | 'draft_reply'
  | 'approve'
  | 'send'
  | 'reassign';

export type InboxPermissions = Record<InboxAction, boolean>;

export interface ThreadMessage {
  id: string;
  from: string;
  date: string; // ISO datetime
  snippet: string;
}

export interface ExtractionField {
  key: string;
  label: string;
  value: string;
  confidence: FieldConfidence;
  required?: boolean;
  edited?: boolean;
}

export interface OutgoingDraft {
  from: string;
  to: string;
  cc: string;
  subject: string;
  body: string;
  relatedDoc?: string;
  amount?: number;
  aiGenerated: boolean;
}

// The system-generated quotation PDF attached to an outgoing email in the
// focused quote-send workflow. Only the platform's own quotation PDF may be
// attached here — there is no generic file upload. `signature` captures the
// quote's sendable contents at attach time so a later edit is detectable as
// stale ("add the latest version before sending").
export interface QuoteAttachment {
  fileName: string; // e.g. "QTN-2026-1007.pdf"
  qtnNumber: string; // e.g. "QTN/2026/1007"
  fileType: string; // 'PDF'
  quoteValue: number;
  signature: string; // staleness signature of the quote at attach time
  addedBy: string;
  addedAt: string; // ISO datetime
  version?: string; // e.g. "V2 · Revised" / "Corrected" — shown on the chip
  sizeLabel?: string; // e.g. "146 KB" — friendly file size on the chip
  kind?: 'quotation' | 'revised' | 'corrected'; // which workflow generated it
}

// The system-generated Sales Order PDF attached to an outgoing email in the PO
// Verification → SO Generation workflow. Like QuoteAttachment, this is the
// platform's own generated document — there is no generic file upload. It is
// only ever created by "Add Sales Order to Email" once the SO has been
// generated, and carries the SO number/value shown on the composer chip.
export interface SalesOrderAttachment {
  fileName: string; // e.g. "SO-2026-0501.pdf"
  soNumber: string; // e.g. "SO/2026/0501"
  fileType: string; // 'PDF'
  value: number; // SO grand total at attach time
  addedBy: string;
  addedAt: string; // ISO datetime
  sizeLabel?: string; // e.g. "148 KB" — friendly file size on the chip
  // Set when this is a revised Sales Order Acknowledgement (SO Revision flow).
  // Drives the revision label shown on the composer chip.
  revisionNumber?: number; // e.g. 2 → "Revision 2"
  revisionLabel?: string; // e.g. "Rev 2 · Revised"
  kind?: 'sales_order' | 'revised'; // which workflow generated it
}

// The system-generated PO vs Quote Mismatch Report PDF. Produced on demand from
// the SAME verification fields the on-screen comparison table renders, so the
// document and the screen can never disagree. Attached to an outgoing email by
// "Attach Report to Email" in the PO Verification workspace.
export interface MismatchReportAttachment {
  fileName: string; // e.g. "Mismatch-Report-PO-8842.pdf"
  reportNo: string; // e.g. "MMR/PO-8842"
  fileType: string; // 'PDF'
  poNumber: string;
  quotationNumber?: string;
  mismatchCount: number; // unreconciled fields at attach time
  matchedCount: number;
  addedBy: string;
  addedAt: string; // ISO datetime
  sizeLabel?: string; // e.g. "12 KB" — friendly file size on the chip
}

export interface InboxEmail {
  id: string;
  senderName: string;
  senderEmail: string;
  recipient: string;
  cc: string[];
  subject: string;
  receivedAt: string; // ISO datetime
  body: string;
  thread: ThreadMessage[];
  classification: EmailClassification;
  aiConfidence: number; // 0–100 overall
  read: boolean;
  needsReview: boolean;
  officeId: string;
  owner: string;
  partyId?: string;
  customerName?: string;
  customerCode?: string;
  linkedQuotation?: string;
  linkedPO?: string;
  linkedSO?: string;
  quotationSendId?: string; // set when this is an outbound "Review & Send" for a quotation
  // PO vs Quote Verification (Verification list → Open). When set, the inbox
  // right panel renders the two-step verification workflow instead of the
  // generic composer. Holds the linked SalesOrder id.
  poVerifyId?: string;
  // Revision workflow (Quotes Needing Revision → Open). When set, the inbox
  // right panel renders the Quote Generator instead of the generic composer.
  revisionSendId?: string; // quotation id this revision targets
  // Sales Order Revision workflow (Sales Order Revisions → Open). When set, the
  // inbox right panel renders the Sales Order Revision workspace instead of the
  // generic composer. Holds the linked SalesOrder id being revised.
  soRevisionId?: string;
  // Inquiry bundling. `inquiryId` is the STABLE key of the inquiry this email
  // belongs to (the quotation behind the enquiry) — set explicitly on every
  // email that is part of an inquiry conversation, whatever thread it arrived
  // in. When absent it is derived from the workflow ids / document numbers (see
  // lib/inquiry.ts), so older records still group correctly.
  inquiryId?: string;
  inquiryNo?: string; // linked inquiry identifier shown in the centre panel
  queueLabel?: string; // e.g. "Quote Needs Revision"
  requestedChanges?: RequestedChange[]; // customer-requested old → new changes
  reviewDate?: string; // manually-set next review date on the linked record
  // Which right-panel workflow has PREPARED this email for the shared middle
  // composer. Set when a right-panel "Add … to Email" / "Request Updated PO"
  // action populates the composer; cleared once the email is sent / reset. For
  // PO verification it also distinguishes the two resolution paths.
  composeIntent?: 'revision' | 'po-request' | 'quote-correct' | 'so-send' | 'so-revise' | 'mismatch-report';
  // Focused quote-send workflow: the system-generated quotation PDF attached to
  // this outgoing email. Only ever set/cleared from the Quote Tools panel.
  attachedQuote?: QuoteAttachment;
  // PO Verification → SO Generation workflow: the system-generated Sales Order
  // PDF attached to this outgoing email. Only ever set/cleared from the SO
  // Generation panel's "Add Sales Order to Email" / "Remove" actions.
  attachedSalesOrder?: SalesOrderAttachment;
  // PO Verification workflow: the system-generated PO vs Quote Mismatch Report
  // PDF. Only ever set/cleared from the comparison panel's "Attach Report to
  // Email" action and the composer's own Remove button.
  attachedReport?: MismatchReportAttachment;
  extraction: ExtractionField[];
  extractionConfirmed: boolean;
  // AI Requirement Extraction (inquiry workspace). The line-level requirement is
  // DERIVED from `extraction` (see lib/requirementExtraction.ts) rather than
  // stored, so only a human's own corrections live here: the datasheet edits
  // saved from the line-item detail drawer, keyed by requirement-item id, and
  // the ids of the lines a human has explicitly confirmed.
  requirementEdits?: Record<string, Record<string, string>>;
  requirementConfirmed?: string[];
  // The item code a human picked for a line themselves, overruling the automatic
  // Item Master match. Keyed by requirement-item id → ItemCode id.
  requirementItemMatch?: Record<string, string>;
  // Decodification options set by hand on a line, keyed by requirement-item id →
  // the master's option-group key → the option code chosen.
  requirementOptions?: Record<string, Record<string, string>>;
  // An option a sales user typed themselves, on a group the decodification
  // master does not offer it on, with the price they are quoting it at. Keyed by
  // requirement-item id -> option-group key.
  requirementCustomOptions?: Record<string, Record<string, { label: string; price: number }>>;
  // Deviations, limitation warnings and custom prices a human has accepted on a
  // line. Keyed by requirement-item id -> acknowledgement keys. The keys carry
  // the value they vouch for, so changing a selection retires its own tick.
  requirementAcknowledged?: Record<string, string[]>;
  validationFailed?: boolean; // commercial validation failed (e.g. PO vs quote mismatch)
  draft?: OutgoingDraft;
  draftSaved: boolean;
  sent: boolean;
  sentAt?: string;
}
