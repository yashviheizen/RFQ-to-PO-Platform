// Components & accessories supplied WITH an instrument — flanges, gaskets,
// enclosures, valves, cable. The client's workbook names these in every
// ACCESSORIES block but never gave them codes, so they are authored here.
//
// Each component group carries a minimal decodification master (Size / MOC),
// which is what lets a component's own attributes resolve through the same
// three-master spine as any finished good, rather than being duplicated into
// every instrument master that happens to offer one.
import type {
  DecodificationMaster,
  ItemCategory,
  ItemCode,
  ItemGroup,
  SpecOption,
} from '@/types';

export const COMPONENT_CATEGORY: ItemCategory = {
  id: 'icat-components',
  name: 'Components & Accessories',
  sortOrder: 90,
};

const MOC: SpecOption[] = [
  { code: 'S4', label: 'SS 304', isDefault: false },
  { code: 'S6', label: 'SS 316', isDefault: true },
  { code: 'S6L', label: 'SS 316L', isDefault: false },
  { code: 'CS', label: 'Carbon Steel', isDefault: false },
  { code: 'CU', label: 'Custom', isDefault: false, requiresText: true },
];

const SIZES: SpecOption[] = [
  { code: 'H', label: '1/2"', isDefault: true },
  { code: 'T', label: '3/4"', isDefault: false },
  { code: 'O', label: '1"', isDefault: false },
  { code: 'CU', label: 'Custom', isDefault: false, requiresText: true },
];

/** Minimal master: what size, and what it is made of. */
function componentMaster(groupId: string, name: string, withSize: boolean): DecodificationMaster {
  const rows = [
    {
      kind: 'select' as const,
      id: `${groupId}-moc`,
      key: 'moc',
      label: 'MOC',
      codePosition: 1,
      options: MOC.map((o) => ({ ...o })),
    },
  ];
  if (withSize)
    rows.unshift({
      kind: 'select' as const,
      id: `${groupId}-size`,
      key: 'size',
      label: 'Size',
      codePosition: 0,
      options: SIZES.map((o) => ({ ...o })),
    });
  return {
    id: `idec-${groupId}`,
    itemGroupId: `igrp-${groupId}`,
    name: `${name} — Datasheet`,
    version: 1,
    blocks: [{ id: `blk-${groupId}`, name, rows }],
    active: true,
  };
}

interface GroupSeed {
  slug: string;
  name: string;
  prefix: string;
  withSize: boolean;
  items: { size: string; name: string; price: number; unit?: string }[];
}

const GROUPS: GroupSeed[] = [
  {
    slug: 'flanges', name: 'Flanges', prefix: 'FLNG', withSize: true,
    items: [
      { size: 'DN25', name: 'Matching Flange DN25 ASA 150#', price: 1850 },
      { size: 'DN50', name: 'Matching Flange DN50 ASA 150#', price: 2400 },
      { size: 'DN80', name: 'Matching Flange DN80 ASA 150#', price: 3200 },
      { size: 'DN100', name: 'Matching Flange DN100 ASA 150#', price: 4100 },
    ],
  },
  {
    slug: 'gaskets-fasteners', name: 'Gaskets & Fasteners', prefix: 'GSKT', withSize: true,
    items: [
      { size: 'DN25', name: 'Gasket & Nut Bolt Set DN25', price: 420, unit: 'Set' },
      { size: 'DN50', name: 'Gasket & Nut Bolt Set DN50', price: 640, unit: 'Set' },
      { size: 'DN80', name: 'Gasket & Nut Bolt Set DN80', price: 890, unit: 'Set' },
      { size: 'Std', name: 'Stud & Nut Set ASTM A193 Gr.B7', price: 1150, unit: 'Set' },
    ],
  },
  {
    slug: 'fittings', name: 'Pipe Fittings', prefix: 'FITT', withSize: true,
    items: [
      { size: '1/2"', name: 'Hex Nipple 1/2" NPT', price: 180 },
      { size: '1/2"', name: 'Tee 1/2" OD', price: 260 },
      { size: '1/2"', name: 'Union 1/2" OD', price: 310 },
      { size: '1/2"', name: 'NPT Plug 1/2" SCH 40', price: 95 },
      { size: '1/2"', name: 'Connector 1/2" NPT x 1/2" OD', price: 240 },
      { size: '1/2"', name: 'Seamless Tube 1/2" x 1.65mm', price: 320, unit: 'Mtr' },
      { size: '3"', name: 'Condensate Pot 3" with 1/2" Connection', price: 4200 },
    ],
  },
  {
    slug: 'accessory-valves', name: 'Accessory Valves', prefix: 'AVLV', withSize: true,
    items: [
      { size: '1/2"', name: 'Needle Valve 1/2"', price: 1450 },
      { size: '1/2"', name: 'Globe Valve 1/2"', price: 1980 },
      { size: '1/2"', name: 'Drain Valve 1/2"', price: 1320 },
      { size: '1/2"', name: '3-Way Manifold Valve', price: 5600 },
      { size: '1/2"', name: '5-Way 3-Valve Manifold', price: 7400 },
      { size: '1/2"', name: 'Air Vent Stop Plug 3/4" BSP', price: 210 },
      { size: '1/2"', name: 'Needle Control Valve', price: 1680 },
    ],
  },
  {
    slug: 'enclosures', name: 'Enclosures & Mounting', prefix: 'ENCL', withSize: false,
    items: [
      { size: 'Std', name: 'FRP Panel', price: 6800 },
      { size: 'Std', name: 'FRP Box', price: 4200 },
      { size: 'Std', name: 'Junction Box ABS', price: 1250 },
      { size: 'Std', name: 'Mounting Bracket', price: 980 },
      { size: 'Std', name: 'Sunshade / Weather Hood', price: 1450 },
    ],
  },
  {
    slug: 'cable-wiring', name: 'Cable & Wiring', prefix: 'CABL', withSize: false,
    items: [
      { size: 'Std', name: 'Extra Wire (per metre)', price: 95, unit: 'Mtr' },
      { size: 'Std', name: 'Cable Gland 1/2" NPT Double Compression', price: 340 },
      { size: 'Std', name: 'Conduit Pipe', price: 210, unit: 'Mtr' },
    ],
  },
  {
    slug: 'switches-sensors', name: 'Switches & Sensors', prefix: 'SWSN', withSize: false,
    items: [
      { size: 'Std', name: 'Proximity Switch NO/NC', price: 2400 },
      { size: 'Std', name: 'Reed Switch 1 NO + 1 NC 5A', price: 1850 },
      { size: 'Std', name: 'Adjustable Level Switch', price: 2650 },
      { size: 'Std', name: 'Remote Controller Unit', price: 18500 },
    ],
  },
];

export const COMPONENT_GROUPS: ItemGroup[] = GROUPS.map((g) => ({
  id: `igrp-${g.slug}`,
  categoryId: COMPONENT_CATEGORY.id,
  name: g.name,
  prefix: g.prefix,
  modelPrefix: `FMIPL-${g.prefix}-`,
  nextSequence: g.items.length + 1,
  decodificationMasterId: `idec-${g.slug}`,
  active: true,
}));

export const COMPONENT_MASTERS: DecodificationMaster[] = GROUPS.map((g) =>
  componentMaster(g.slug, g.name, g.withSize)
);

export const COMPONENT_ITEM_CODES: ItemCode[] = GROUPS.flatMap((g) =>
  g.items.map((it, n) => ({
    id: `itc-${g.slug}-${n + 1}`,
    itemGroupId: `igrp-${g.slug}`,
    decodificationMasterId: `idec-${g.slug}`,
    code: `${g.prefix}-${String(n + 1).padStart(4, '0')}`,
    size: it.size,
    goodsType: 'finished' as const,
    name: it.name,
    hsnCode: '7307',
    unit: it.unit ?? 'Nos',
    unitPrice: it.price,
    active: true,
  }))
);

/**
 * Workbook accessory wording → the component item it refers to. The client
 * writes these as free text ("Matching Flanges", "Gasket & Nut Bolts"), so the
 * importer matches on a normalised label to attach a catalogue identity.
 */
export const COMPONENT_BY_LABEL: Record<string, string> = {
  'matching flanges': 'itc-flanges-2',
  'mating flanges': 'itc-flanges-2',
  'gasket & nut bolts': 'itc-gaskets-fasteners-2',
  'frp panel': 'itc-enclosures-1',
  'frp box': 'itc-enclosures-2',
  'junction box': 'itc-enclosures-3',
  'mounting bracket': 'itc-enclosures-4',
  'extra wire': 'itc-cable-wiring-1',
  'cable gland': 'itc-cable-wiring-2',
  'conduit pipe': 'itc-cable-wiring-3',
  'proximity switch': 'itc-switches-sensors-1',
  'controller': 'itc-switches-sensors-4',
  'drain valve': 'itc-accessory-valves-3',
  'needle control valve': 'itc-accessory-valves-7',
  'needle valve': 'itc-accessory-valves-1',
  'globe valve': 'itc-accessory-valves-2',
  'manifold valve': 'itc-accessory-valves-4',
  'isolation': 'itc-accessory-valves-5',
  'air vent': 'itc-accessory-valves-6',
  'hex nipple': 'itc-fittings-1',
  'nipple': 'itc-fittings-1',
  'tee': 'itc-fittings-2',
  'union': 'itc-fittings-3',
  'plug': 'itc-fittings-4',
  'npt plug': 'itc-fittings-4',
  'connector': 'itc-fittings-5',
  'seamless tube': 'itc-fittings-6',
  'condense pot': 'itc-fittings-7',
  'stud/nut type': 'itc-gaskets-fasteners-4',
};
