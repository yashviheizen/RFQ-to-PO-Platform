// Throwaway. Dumps the in-memory seed arrays to JSON for flow-os to import.
// The data modules import their types with `import type`, which is erased at
// runtime, so no path-alias resolution is needed.
//
//   npx tsx scripts/export-seed-json.ts <out-dir>
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ITEM_CATEGORIES_SEED } from '../src/data/itemCategories'
import { ITEM_GROUPS } from '../src/data/itemGroups'
import { DECODIFICATION_MASTERS } from '../src/data/decodificationMasters'
import { DECODIFICATION_RULES } from '../src/data/decodificationRules'
import { ITEM_CODES } from '../src/data/itemCodes'
import { PRODUCT_LIMITATIONS } from '../src/data/productLimitations'
import { HSN } from '../src/data/masters'

const outDir = process.argv[2]
if (!outDir) throw new Error('usage: tsx scripts/export-seed-json.ts <out-dir>')
mkdirSync(outDir, { recursive: true })

const files = {
  'item-categories.json': ITEM_CATEGORIES_SEED,
  'item-groups.json': ITEM_GROUPS,
  'decodification-masters.json': DECODIFICATION_MASTERS,
  'decodification-rules.json': DECODIFICATION_RULES,
  'item-codes.json': ITEM_CODES,
  'product-limitations.json': PRODUCT_LIMITATIONS,
  'hsn.json': HSN,
}

for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(outDir, name), `${JSON.stringify(data, null, 2)}\n`)
  const count = Array.isArray(data) ? data.length : Object.keys(data).length
  console.log(`${name}: ${count}`)
}
