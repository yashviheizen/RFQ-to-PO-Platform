// Regenerates src/data/productLimitations.ts and src/data/flowSizing.ts from
// flow-os's committed product seed data, which is the authoritative parse of
// the Flowtech guide and flow-sizing PDFs.
//
// The flattening below mirrors packages/db/prisma/products/import-*.ts in
// flow-os one-for-one. When that changes, change this — the point of
// generating rather than hand-editing is that the prototype and the database
// cannot quietly disagree about what a limitation is.
//
//   npx tsx scripts/sync-flowos-products.ts ../flow-os/packages/db/prisma/seed-data/products
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const seedDir = process.argv[2]
if (!seedDir) throw new Error('usage: tsx scripts/sync-flowos-products.ts <flow-os-seed-dir>')

const read = <T>(name: string): T => JSON.parse(readFileSync(join(seedDir, name), 'utf8')) as T

type Operator =
  | 'GTE' | 'GT' | 'LTE' | 'LT' | 'RANGE' | 'MAX_ONLY' | 'FIXED' | 'CATEGORICAL' | 'UNSPECIFIED'

interface GuideHardLimit {
  parameter: string
  qualifier?: string | null
  operator: Operator
  minValue?: number | null
  maxValue?: number | null
  textValue?: string | null
  unit?: string | null
  note?: string | null
}
interface GuideProduct {
  product: string
  service: string
  accuracy: string
  hardLimits: GuideHardLimit[]
  notSuitable: string[]
  keyLimitations: string[]
  installation: string[]
}
interface LegacyLimitation {
  id: string
  scope: 'group' | 'item'
  targetId: string
  kind: 'limitation' | 'restriction' | 'recommendation'
  title: string
  detail: string
  parameter?: string
  minValue?: string
  maxValue?: string
  unit?: string
  suggestedAlternative?: string
  documentName?: string
  active: boolean
}
interface SizingRow {
  sizeLabel: string
  variant?: string | null
  connectionType?: string | null
  bodyDia?: string | null
  conditionLabel?: string | null
  conditionValue?: number | null
  minFlow: number
  maxFlow: number
  flowUnit: 'M3_HR' | 'LPM' | 'LPH' | 'KG_HR'
  temperatureC?: number | null
  densityKgM3?: number | null
}
interface SizingTable {
  table: string
  prefix: string
  phase?: 'Liquid' | 'Gas' | 'Steam' | null
  variant?: string | null
  rows: SizingRow[]
}
interface ItemGroupSeed {
  id: string
  prefix: string
}

const GUIDE_DOCUMENT = 'Flowtech Product Limitations & Restrictions Guide'
// Stamped on every generated row: these come from a document import, not from a
// person editing the master, and the screen has to show something for "by".
const IMPORT_STAMP = { updatedAt: '2026-08-26', updatedBy: 'Guide import' }

// Two of the prototype's eight are superseded — lim-emf-conductivity restates
// the guide's `>= 5 uS/cm`, and lim-flow-range's content is now the sizing
// tables it used to point at as a missing spreadsheet.
const SUPERSEDED = new Set(['lim-emf-conductivity', 'lim-flow-range'])

const groups = read<ItemGroupSeed[]>('item-groups.json')
const groupIdByPrefix = new Map(groups.map((g) => [g.prefix, g.id]))
const guideMap = read<Record<string, string>>('guide-product-map.json')

interface OutLimitation {
  id: string
  itemGroupId?: string
  itemCodeId?: string
  kind: string
  title: string
  detail: string
  parameter?: string
  qualifier?: string
  operator?: string
  minValue?: number
  maxValue?: number
  textValue?: string
  unit?: string
  suggestedAlternative?: string
  documentName?: string
  active: boolean
  updatedAt: string
  updatedBy: string
}

const limitations: OutLimitation[] = []

for (const product of read<GuideProduct[]>('guide-limitations.json')) {
  const prefix = guideMap[product.product]
  const itemGroupId = prefix === undefined ? undefined : groupIdByPrefix.get(prefix)
  if (itemGroupId === undefined) throw new Error(`unmapped guide product: ${product.product}`)
  const slug = (prefix as string).toLowerCase()
  let n = 0
  const push = (row: Omit<OutLimitation, 'id' | 'itemGroupId' | 'active' | 'updatedAt' | 'updatedBy'>) =>
    limitations.push({
      id: `lim-${slug}-${String(++n).padStart(2, '0')}`,
      itemGroupId,
      ...row,
      documentName: GUIDE_DOCUMENT,
      active: true,
      ...IMPORT_STAMP,
    })

  for (const limit of product.hardLimits) {
    push({
      kind: 'restriction',
      title: [limit.parameter, limit.qualifier].filter(Boolean).join(' — '),
      detail: limit.note ?? limit.textValue ?? limit.parameter,
      parameter: limit.parameter,
      qualifier: limit.qualifier ?? undefined,
      operator: limit.operator.toLowerCase(),
      minValue: limit.minValue ?? undefined,
      maxValue: limit.maxValue ?? undefined,
      textValue: limit.textValue ?? undefined,
      unit: limit.unit ?? undefined,
    })
  }
  for (const text of product.notSuitable) push({ kind: 'not_suitable', title: text, detail: text })
  for (const text of product.keyLimitations) push({ kind: 'limitation', title: text, detail: text })
  for (const text of product.installation) push({ kind: 'installation', title: text, detail: text })
}

for (const legacy of read<LegacyLimitation[]>('product-limitations.json')) {
  if (SUPERSEDED.has(legacy.id)) continue
  if (legacy.scope !== 'group') throw new Error(`unhandled limitation scope: ${legacy.id}`)
  limitations.push({
    id: legacy.id,
    itemGroupId: legacy.targetId,
    kind: legacy.kind,
    title: legacy.title,
    detail: legacy.detail,
    parameter: legacy.parameter,
    // Bounds stay unstructured: these six are construction and pairing rules
    // the guide does not restate, and their bounds are prose.
    textValue: [legacy.minValue, legacy.maxValue].filter(Boolean).join(' – ') || undefined,
    unit: legacy.unit,
    suggestedAlternative: legacy.suggestedAlternative,
    documentName: legacy.documentName,
    active: legacy.active,
    updatedAt: '2026-08-24',
    updatedBy: 'Review meeting',
  })
}

const TO_M3H: Record<string, number> = { M3_HR: 1, LPM: 0.06, LPH: 0.001 }
const NOMINAL = /^(?:DN)?\s*([\d.]+)\s*(?:(?:NB|MM)(?:\s+.+)?)?$/i

interface OutSizing {
  id: string
  itemGroupId: string
  phase?: string
  variant?: string
  sizeLabel: string
  sizeNominalMm?: number
  connectionType?: string
  bodyDia?: string
  conditionLabel?: string
  conditionValue?: number
  minFlow: number
  maxFlow: number
  flowUnit: string
  minM3h?: number
  maxM3h?: number
  temperatureC?: number
  densityKgM3?: number
  seq: number
}

const sizingTables = read<SizingTable[]>('flow-sizing.json')
const tablesByPrefix = new Map<string, SizingTable[]>()
for (const table of sizingTables) {
  tablesByPrefix.set(table.prefix, [...(tablesByPrefix.get(table.prefix) ?? []), table])
}

const sizing: OutSizing[] = []
for (const [prefix, tables] of tablesByPrefix) {
  const itemGroupId = groupIdByPrefix.get(prefix)
  if (itemGroupId === undefined) throw new Error(`unmapped sizing prefix: ${prefix}`)
  let seq = 0
  for (const table of tables) {
    for (const row of table.rows) {
      const factor = row.flowUnit === 'KG_HR' ? undefined : TO_M3H[row.flowUnit]
      const nominal = NOMINAL.exec(row.sizeLabel)
      sizing.push({
        id: `fsr-${prefix.toLowerCase()}-${String(seq).padStart(3, '0')}`,
        itemGroupId,
        phase: table.phase?.toLowerCase(),
        variant: row.variant ?? table.variant ?? undefined,
        sizeLabel: row.sizeLabel,
        sizeNominalMm: nominal === null ? undefined : Math.round(Number(nominal[1])),
        connectionType: row.connectionType ?? undefined,
        bodyDia: row.bodyDia ?? undefined,
        conditionLabel: row.conditionLabel ?? undefined,
        conditionValue: row.conditionValue ?? undefined,
        minFlow: row.minFlow,
        maxFlow: row.maxFlow,
        flowUnit: row.flowUnit.toLowerCase(),
        minM3h: factor === undefined ? undefined : round6(row.minFlow * factor),
        maxM3h: factor === undefined ? undefined : round6(row.maxFlow * factor),
        temperatureC: row.temperatureC ?? undefined,
        densityKgM3: row.densityKgM3 ?? undefined,
        seq: seq++,
      })
    }
  }
}

// The DB column is Decimal(18,6); binary floating point leaves 0.06 * 3 as
// 0.18000000000000002, which would render in the UI exactly like that.
function round6(n: number): number {
  return Number(n.toFixed(6))
}

function emit(rows: object[], type: string, constName: string, banner: string): string {
  const body = rows
    .map((row) => {
      const fields = Object.entries(row)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `    ${k}: ${JSON.stringify(v)},`)
        .join('\n')
      return `  {\n${fields}\n  },`
    })
    .join('\n')
  return `import type { ${type} } from '@/types';\n\n${banner}\nexport const ${constName}: ${type}[] = [\n${body}\n];\n`
}

writeFileSync(
  'src/data/productLimitations.ts',
  emit(
    limitations,
    'ProductLimitation',
    'PRODUCT_LIMITATIONS',
    `// Generated by scripts/sync-flowos-products.ts — do not edit by hand.\n// ${limitations.length} rules: the Flowtech Product Limitations & Restrictions\n// Guide, plus the construction and pairing rules from review that it does not\n// restate. Editable in Master → Product Limitations; edits live in memory only.`,
  ),
)
writeFileSync(
  'src/data/flowSizing.ts',
  emit(
    sizing,
    'FlowSizingRange',
    'FLOW_SIZING_RANGES',
    `// Generated by scripts/sync-flowos-products.ts — do not edit by hand.\n// ${sizing.length} bands from the Flowtech Flow Sizing Reference. This is the\n// table the limitation guide defers to for "is this size right for the duty".`,
  ),
)

console.log(`productLimitations.ts: ${limitations.length}`)
console.log(`flowSizing.ts: ${sizing.length}`)
