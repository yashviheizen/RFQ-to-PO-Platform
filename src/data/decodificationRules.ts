import type { SpecRule } from '@/types';

// Conditional defaults stated in review. Kept out of the generated master file
// so re-running the workbook importer never discards them.
export const DECODIFICATION_RULES: Record<string, SpecRule[]> = {
  'idec-tubular-level-indicator': [
    {
      id: 'rule-tli-scale-ms',
      whenKey: 'cage-moc',
      whenOptionCodes: ['CM'], // MS
      thenKey: 'scale-moc',
      thenOptionCode: 'SA1', // Acrylic, mounted separately
      note: 'MS cage takes an acrylic scale mounted separately — corrosion on MS compromises a directly marked scale.',
    },
    {
      id: 'rule-tli-scale-non-ms',
      whenKey: 'cage-moc',
      whenOptionCodes: ['CS1', 'CS2', 'CS3', 'CP', 'CF'], // SS 304 / 316 / 316L / PVC / FRP
      thenKey: 'scale-moc',
      thenOptionCode: 'DR', // Direct engraved on channel
      note: 'A non-MS cage takes the scale engraved directly on the cage.',
    },
    {
      id: 'rule-tli-flange-pp',
      whenKey: 'cage-moc',
      whenOptionCodes: ['CP'], // PP / PVC bodied
      thenKey: 'flange-type',
      thenOptionCode: 'W', // Welded
      note: 'PP takes a welded flange. Confirm against the current master sheet — an older revision states a conflicting rule.',
    },
    {
      id: 'rule-tli-flange-metal',
      whenKey: 'cage-moc',
      whenOptionCodes: ['CM', 'CS1', 'CS2', 'CS3'], // MS / SS 304 / SS 316 / SS 316L
      thenKey: 'flange-type',
      thenOptionCode: 'SO', // Slip-on
      note: 'MS, SS 304 and SS 316 take a slip-on flange.',
    },
  ],
};
