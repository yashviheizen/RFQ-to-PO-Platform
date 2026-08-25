import { SelectField, TextField } from '@/components/ui';
import type { DecodificationMaster, VariantAxis, VariantKind } from '@/types';

/**
 * The factor a product family is catalogued on. Most families release one code
 * per line size, but the datasheets are explicit that others do not: a smart
 * pressure transmitter is catalogued by PRESSURE RANGE TYPE, a metal tube
 * rotameter by F/F LENGTH, a displacer switch by NO. OF SET POINTS. Chosen once
 * on the group, it names the field on every code released under it.
 */
const KINDS: { value: VariantKind; label: string }[] = [
  { value: 'size', label: 'Size — compared by nominal bore (DN50 ≡ 50 NB)' },
  { value: 'length', label: 'Length — a physical dimension, not a bore' },
  { value: 'range', label: 'Range — a catalogued measuring or pressure range' },
  { value: 'count', label: 'Count — how many of something (set points, paths)' },
  { value: 'other', label: 'Other — matched exactly as written' },
];

const SIZE_STANDARDS = [
  { value: 'DN', label: 'DN — DN50' },
  { value: 'NB', label: 'NB — 50 NB' },
  { value: 'THREAD', label: 'Thread — 1/2" NPT' },
  { value: 'LENGTH', label: 'Length — 500 mm' },
  { value: 'OTHER', label: 'Other — 38 X 38' },
];

/** Coded option groups in the master; a free-text row can never be an axis. */
export function axisCandidates(master: DecodificationMaster | null) {
  if (!master) return [];
  return master.blocks.flatMap((b) =>
    b.rows.flatMap((r) =>
      r.kind === 'select' ? [{ key: r.key, label: r.label, count: r.options.length }] : []
    )
  );
}

export function VariantAxisFields({
  value,
  master,
  onChange,
  locked,
}: {
  value: VariantAxis;
  /** The group's master, when it has one — needed to offer a binding. */
  master: DecodificationMaster | null;
  onChange: (next: VariantAxis) => void;
  /** True once codes exist: changing the axis would restate every one of them. */
  locked?: boolean;
}) {
  const candidates = axisCandidates(master);
  const patch = (p: Partial<VariantAxis>) => onChange({ ...value, ...p });

  const bind = (key: string) => {
    if (!key) {
      const { masterKey: _drop, ...rest } = value;
      onChange(rest);
      return;
    }
    const hit = candidates.find((c) => c.key === key);
    patch({ masterKey: key, label: hit ? titleCase(hit.label) : value.label });
  };

  return (
    <>
      <TextField
        label="Catalogued by"
        required
        value={value.label}
        disabled={locked}
        onChange={(e) => patch({ label: e.target.value })}
        placeholder="e.g. Line Size, Sensor Range"
        hint={
          locked
            ? 'Locked — codes have already been released on this axis.'
            : 'Names the field on every item code in this family.'
        }
      />
      <SelectField
        label="Type"
        required
        value={value.kind}
        disabled={locked}
        options={KINDS}
        onChange={(e) => {
          const kind = e.target.value as VariantKind;
          const next: VariantAxis = { ...value, kind };
          if (kind !== 'size') delete next.sizeStandard;
          else next.sizeStandard = next.sizeStandard ?? 'DN';
          onChange(next);
        }}
      />
      {value.kind === 'size' && (
        <SelectField
          label="Written as"
          value={value.sizeStandard ?? 'DN'}
          disabled={locked}
          options={SIZE_STANDARDS}
          onChange={(e) => patch({ sizeStandard: e.target.value as VariantAxis['sizeStandard'] })}
          hint="How this family writes its sizes."
        />
      )}
      <SelectField
        label="Values from the datasheet"
        value={value.masterKey ?? ''}
        disabled={locked || !candidates.length}
        options={candidates.map((c) => ({
          value: c.key,
          label: `${c.label} (${c.count} options)`,
        }))}
        placeholder={candidates.length ? 'Typed in by hand' : 'No master authored yet'}
        onChange={(e) => bind(e.target.value)}
        hint={
          value.masterKey
            ? 'Codes are released from these options, and the line selection is pinned by the code.'
            : 'Bind to an option group to release codes from the datasheet instead of typing them.'
        }
      />
    </>
  );
}

function titleCase(s: string) {
  return s === s.toUpperCase()
    ? s
        .toLowerCase()
        .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    : s;
}
