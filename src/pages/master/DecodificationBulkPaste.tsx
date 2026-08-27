import { useCallback, useMemo } from 'react';
import type {
  ComponentOption,
  DecodificationMaster,
  ItemGroup,
  ProcessContact,
  SpecBlock,
  SpecOption,
  SpecRow,
} from '@/types';
import { BulkPasteModal } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { blankMaster } from '@/lib/masterTemplates';
import {
  matchOption,
  normaliseHeader,
  parseBoolCell,
  parseNumberCell,
  type BulkColumn,
  type BulkReport,
  type BulkRow,
  type BulkSummary,
} from '@/lib/bulkPaste';

/**
 * Decodification Master — bulk paste.
 *
 * A datasheet arrives as a workbook: one line per OPTION, with the option
 * group's name repeated down the rows that belong to it. That is the shape
 * this reads, because it is the shape the source document already has —
 * asking someone to pivot it into one-row-per-group before importing would put
 * the transcription back in Excel, which is the work being removed.
 *
 *   Datasheet          Block         Section        Row                Code  Option
 *   Vortex — DS        Flowmeter     BODY           Body Material      FT1   SS 304
 *   Vortex — DS        Flowmeter     BODY           Body Material      FT2   SS 316
 *
 * Rows merge rather than replace. A pasted line that names a group already in
 * the master adds its option to that group; one that names an option code
 * already there updates its label, price and default flag. Nothing in the
 * master that the paste does not mention is touched, and publishing goes
 * through the same versioned upsert the editor uses (invariant R8), so lines
 * quoted against the previous version keep resolving.
 */

const KIND_OPTIONS = [
  { value: 'select', label: 'Option group' },
  { value: 'field', label: 'Field' },
  { value: 'components', label: 'Components' },
  { value: 'section', label: 'Section heading' },
];

const CONTACT_OPTIONS = [
  { value: 'process_contact', label: 'Process contact' },
  { value: 'non_process_contact', label: 'Non-process contact' },
];

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq += 1)}`;
const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || uid('key');

/** What one pasted line resolves to before its verdict is written. */
interface Resolved {
  /** The master to merge into, or the family a new one would be authored for. */
  master: DecodificationMaster | null;
  group: ItemGroup | null;
  masterIsNew: boolean;
  blockName: string;
  section: string;
  kind: SpecRow['kind'];
  label: string;
  key: string;
  codePosition: number | null;
  processContact: ProcessContact | null;
  optionCode: string;
  optionLabel: string;
  isDefault: boolean | null;
  priceDelta: number | null;
  note: string;
  cellErrors: Record<string, string>;
  cellWarnings: Record<string, string>;
}

export function DecodificationBulkPaste({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    decodificationMasters,
    itemGroups,
    upsertDecodificationMaster,
    upsertItemGroup,
    addToast,
  } = useApp();

  const groupById = useMemo(() => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);

  const columns: BulkColumn[] = useMemo(
    () => [
      {
        key: 'master',
        label: 'Datasheet / Family',
        required: true,
        width: '190px',
        hint: 'The master by name, or the product family it belongs to.',
        aliases: ['master', 'datasheet', 'family', 'productfamily', 'itemgroup', 'group'],
        options: [
          ...decodificationMasters.map((m) => ({
            value: m.name,
            label: `${m.name} (v${m.version})`,
          })),
          ...itemGroups
            .filter((g) => !g.decodificationMasterId && g.active)
            .map((g) => ({ value: g.name, label: `${g.name} — no datasheet yet` })),
        ],
        example: decodificationMasters[0]?.name ?? 'Vortex Flowmeter — Datasheet',
      },
      {
        key: 'block',
        label: 'Block',
        width: '150px',
        hint: 'Sub-assembly. Blank means the first block of the datasheet.',
        aliases: ['block', 'assembly', 'part', 'subassembly'],
        example: '',
      },
      {
        key: 'section',
        label: 'Section',
        width: '150px',
        hint: 'Heading this row sits under. Created if the datasheet lacks it.',
        aliases: ['section', 'heading', 'category', 'sectionheading'],
        example: 'BODY',
      },
      {
        key: 'kind',
        label: 'Row Type',
        width: '130px',
        hint: 'Blank is read from the line — an option code means an option group.',
        aliases: ['kind', 'rowtype', 'type', 'rowkind'],
        options: KIND_OPTIONS,
        example: 'Option group',
      },
      {
        key: 'label',
        label: 'Row Label',
        required: true,
        width: '180px',
        hint: 'The question the group answers — Body Material, End Connection.',
        aliases: ['label', 'row', 'field', 'parameter', 'rowlabel', 'optiongroup'],
        example: 'Body Material',
      },
      {
        key: 'rowKey',
        label: 'Field Key',
        width: '140px',
        hint: 'System key. Blank is generated from the label.',
        aliases: ['key', 'fieldkey', 'rowkey', 'code key'],
        example: '',
      },
      {
        key: 'codePosition',
        label: 'Code Position',
        width: '110px',
        hint: 'Where this group sits in the decodification number. Blank = datasheet only.',
        aliases: ['position', 'codeposition', 'segment', 'pos', 'seq'],
        example: '3',
      },
      {
        key: 'processContact',
        label: 'Process contact',
        width: '116px',
        hint: 'Whether the part touches the medium — drives suitability warnings.',
        aliases: ['processcontact', 'contact', 'wetted', 'wettedpart', 'contacttype'],
        options: CONTACT_OPTIONS,
        example: 'Process contact',
      },
      {
        key: 'optionCode',
        label: 'Option Code',
        width: '110px',
        hint: 'The segment this option contributes — FT2, PC1.',
        aliases: ['optioncode', 'code', 'segment code', 'value code'],
        example: 'FT2',
      },
      {
        key: 'optionLabel',
        label: 'Option Label',
        width: '180px',
        aliases: ['option', 'optionlabel', 'value', 'choice', 'optiondescription'],
        example: 'SS 316',
      },
      {
        key: 'isDefault',
        label: 'Default',
        width: '92px',
        hint: 'The standard pick for this group. A group holds at most one.',
        aliases: ['default', 'standard', 'isdefault'],
        options: YES_NO,
        example: 'Yes',
      },
      {
        key: 'priceDelta',
        label: 'Price Delta',
        width: '104px',
        hint: 'What choosing this option adds to the item price. Blank = nothing.',
        aliases: ['price', 'pricedelta', 'adder', 'extra', 'delta'],
        example: '',
      },
      {
        key: 'note',
        label: 'Note',
        width: '190px',
        aliases: ['note', 'remark', 'remarks', 'comment'],
        example: '',
      },
    ],
    [decodificationMasters, itemGroups]
  );

  /** A datasheet named however the sheet names it — master, family or prefix. */
  const resolveTarget = useCallback(
    (text: string): { master: DecodificationMaster | null; group: ItemGroup | null } => {
      const n = normaliseHeader(text);
      if (!n) return { master: null, group: null };
      const byMaster =
        decodificationMasters.find((m) => normaliseHeader(m.name) === n) ??
        decodificationMasters.find((m) => m.id === text.trim());
      if (byMaster)
        return { master: byMaster, group: groupById.get(byMaster.itemGroupId) ?? null };
      const group =
        itemGroups.find((g) => normaliseHeader(g.name) === n) ??
        itemGroups.find((g) => normaliseHeader(g.prefix) === n) ??
        itemGroups.find((g) => normaliseHeader(g.modelPrefix) === n) ??
        null;
      if (!group) return { master: null, group: null };
      const existing = group.decodificationMasterId
        ? decodificationMasters.find((m) => m.id === group.decodificationMasterId) ?? null
        : null;
      return { master: existing, group };
    },
    [decodificationMasters, itemGroups, groupById]
  );

  const resolveRow = useCallback(
    (cells: Record<string, string>): Resolved => {
      const cellErrors: Record<string, string> = {};
      const cellWarnings: Record<string, string> = {};

      const { master, group } = resolveTarget(cells.master ?? '');
      const optionCode = (cells.optionCode ?? '').trim();
      const optionLabelText = (cells.optionLabel ?? '').trim();

      const kindText = (cells.kind ?? '').trim();
      const kindMatch = kindText ? matchOption(kindText, KIND_OPTIONS) : null;
      if (kindText && !kindMatch)
        cellErrors.kind = `"${kindText}" is not a row type.`;
      // Nothing stated: a line carrying an option is an option group, a line
      // carrying only a label is a plain datasheet field.
      const kind = (kindMatch ?? (optionCode || optionLabelText ? 'select' : 'field')) as SpecRow['kind'];

      const posText = (cells.codePosition ?? '').trim();
      let codePosition: number | null = null;
      if (posText) {
        const n = parseNumberCell(posText);
        if (n === null || !Number.isInteger(n) || n < 1)
          cellErrors.codePosition = `"${posText}" is not a whole position number.`;
        else codePosition = n;
        if (kind !== 'select' && !cellErrors.codePosition)
          cellWarnings.codePosition = 'Only an option group carries a code position — it is ignored here.';
      }

      const contactText = (cells.processContact ?? '').trim();
      const contactMatch = contactText ? matchOption(contactText, CONTACT_OPTIONS) : null;
      if (contactText && !contactMatch)
        cellErrors.processContact = `"${contactText}" is neither in process contact nor out of it.`;

      const defaultText = (cells.isDefault ?? '').trim();
      const isDefault = defaultText ? parseBoolCell(defaultText) : null;
      if (defaultText && isDefault === null)
        cellErrors.isDefault = `"${defaultText}" is not a yes or a no.`;

      const priceText = (cells.priceDelta ?? '').trim();
      let priceDelta: number | null = null;
      if (priceText) {
        const n = parseNumberCell(priceText);
        if (n === null) cellErrors.priceDelta = `"${priceText}" is not a number.`;
        else priceDelta = n;
      }

      const label = (cells.label ?? '').trim();

      return {
        master,
        group,
        masterIsNew: !master && !!group,
        blockName: (cells.block ?? '').trim(),
        section: (cells.section ?? '').trim(),
        kind,
        label,
        key: (cells.rowKey ?? '').trim(),
        codePosition,
        processContact: (contactMatch as ProcessContact | null) ?? null,
        optionCode,
        optionLabel: optionLabelText,
        isDefault,
        priceDelta,
        note: (cells.note ?? '').trim(),
        cellErrors,
        cellWarnings,
      };
    },
    [resolveTarget]
  );

  /** The existing row a pasted line targets — by key when given, else by label. */
  const findRow = (block: SpecBlock | undefined, r: Resolved): SpecRow | undefined => {
    if (!block) return undefined;
    if (r.key) return block.rows.find((row) => 'key' in row && row.key === r.key);
    const n = normaliseHeader(r.label);
    return block.rows.find((row) => row.kind === r.kind && normaliseHeader(row.label) === n);
  };

  const blockOf = (master: DecodificationMaster | null, name: string): SpecBlock | undefined => {
    if (!master) return undefined;
    if (!name) return master.blocks[0];
    const n = normaliseHeader(name);
    return master.blocks.find((b) => normaliseHeader(b.name) === n);
  };

  const validate = useCallback(
    (rows: BulkRow[]): BulkReport[] => {
      const resolved = rows.map((r) => resolveRow(r.cells));

      // Two lines cannot give the same option group two different homes in the
      // number, and one group cannot list the same option code twice.
      const positionOwner = new Map<string, string>(); // master|position -> group label
      const positionClash = new Set<number>();
      const optionCount = new Map<string, number>();

      resolved.forEach((r, i) => {
        const masterKey = r.master?.id ?? r.group?.id ?? '';
        if (!masterKey) return;
        if (r.kind === 'select' && r.codePosition !== null) {
          const k = `${masterKey}|${r.codePosition}`;
          const owner = positionOwner.get(k);
          if (owner === undefined) positionOwner.set(k, normaliseHeader(r.label));
          else if (owner !== normaliseHeader(r.label)) positionClash.add(i);
        }
        if (r.optionCode) {
          const k = `${masterKey}|${normaliseHeader(r.blockName)}|${normaliseHeader(r.label)}|${r.optionCode.toLowerCase()}`;
          optionCount.set(k, (optionCount.get(k) ?? 0) + 1);
        }
      });

      // A position already claimed in the master by a DIFFERENT group is the
      // same collision, arriving from the other direction.
      const existingPosition = (r: Resolved): string | null => {
        if (!r.master || r.kind !== 'select' || r.codePosition === null) return null;
        for (const b of r.master.blocks)
          for (const row of b.rows)
            if (
              row.kind === 'select' &&
              row.codePosition === r.codePosition &&
              normaliseHeader(row.label) !== normaliseHeader(r.label) &&
              (!r.key || row.key !== r.key)
            )
              return row.label;
        return null;
      };

      return rows.map((row, i) => {
        const r = resolved[i];
        const errors: Record<string, string> = { ...r.cellErrors };
        const warnings: Record<string, string> = { ...r.cellWarnings };

        const masterText = (row.cells.master ?? '').trim();
        if (!masterText) errors.master = 'A datasheet or product family is required.';
        else if (!r.master && !r.group)
          errors.master = `No datasheet or family matches "${masterText}".`;
        else if (r.masterIsNew)
          warnings.master = `${r.group?.name} has no datasheet — one will be authored and linked to the family.`;

        if (!r.label) errors.label = 'A row label is required.';

        if (r.blockName && r.master && !blockOf(r.master, r.blockName))
          warnings.block = `${r.master.name} has no block "${r.blockName}" — it will be added.`;

        if (r.kind === 'select' || r.kind === 'components') {
          if (r.optionCode && !r.optionLabel)
            errors.optionLabel = 'An option code needs a label to go with it.';
          if (!r.optionCode && r.optionLabel)
            errors.optionCode = 'An option label needs its code.';
          if (!r.optionCode && !r.optionLabel)
            warnings.optionCode = 'No option on this line — only the group itself is imported.';
        } else if (r.optionCode || r.optionLabel) {
          warnings.optionCode = `A ${r.kind === 'section' ? 'section heading' : 'field'} carries no options — the option columns are ignored.`;
        }

        if (positionClash.has(i))
          errors.codePosition = `Position ${r.codePosition} is claimed by another option group in this paste.`;
        else {
          const owner = existingPosition(r);
          if (owner)
            errors.codePosition = `Position ${r.codePosition} already belongs to "${owner}" in this datasheet.`;
        }

        if (r.optionCode) {
          const masterKey = r.master?.id ?? r.group?.id ?? '';
          const k = `${masterKey}|${normaliseHeader(r.blockName)}|${normaliseHeader(r.label)}|${r.optionCode.toLowerCase()}`;
          if ((optionCount.get(k) ?? 0) > 1)
            errors.optionCode = `${r.optionCode} is listed twice for "${r.label}" in this paste.`;
        }

        if (Object.keys(errors).length) return { action: 'error', errors, warnings };

        // What importing would actually change, so the grid can say 'no change'
        // for a sheet that is mostly already on file.
        const block = blockOf(r.master, r.blockName);
        const existingRow = findRow(block, r);
        if (!r.master || !existingRow)
          return {
            action: 'create',
            errors,
            warnings,
            note: r.masterIsNew
              ? `Authors ${r.group?.name}'s datasheet and adds "${r.label}".`
              : `Adds "${r.label}"${r.optionCode ? ` · ${r.optionCode}` : ''}.`,
          };

        if (!r.optionCode) {
          const rowChanged =
            existingRow.kind !== r.kind ||
            existingRow.label !== r.label ||
            (!!r.note && 'note' in existingRow && existingRow.note !== r.note) ||
            (existingRow.kind === 'select' &&
              ((r.codePosition !== null && existingRow.codePosition !== r.codePosition) ||
                (r.processContact !== null && existingRow.processContact !== r.processContact)));
          return rowChanged
            ? { action: 'update', errors, warnings, note: `Updates "${r.label}".` }
            : { action: 'skip', errors, warnings, note: `"${r.label}" already reads exactly this.` };
        }

        if (existingRow.kind !== 'select' && existingRow.kind !== 'components')
          return {
            action: 'error',
            errors: { label: `"${r.label}" is already a ${existingRow.kind} row, which holds no options.` },
            warnings,
          };

        const opt = existingRow.options.find(
          (o) => o.code.toLowerCase() === r.optionCode.toLowerCase()
        );
        if (!opt)
          return {
            action: 'create',
            errors,
            warnings,
            note: `Adds ${r.optionCode} to "${r.label}".`,
          };

        const optChanged =
          opt.label !== r.optionLabel ||
          (r.isDefault !== null && opt.isDefault !== r.isDefault) ||
          (r.priceDelta !== null && opt.priceAdjust?.value !== r.priceDelta) ||
          (!!r.note && opt.note !== r.note);
        return optChanged
          ? { action: 'update', errors, warnings, note: `Updates ${r.optionCode} on "${r.label}".` }
          : { action: 'skip', errors, warnings, note: `${r.optionCode} already reads exactly this.` };
      });
    },
    [resolveRow]
  );

  const onImport = useCallback(
    (rows: BulkRow[], reports: BulkReport[]): BulkSummary => {
      const failures: { line: number; reason: string }[] = [];
      let created = 0;
      let updated = 0;
      let skipped = 0;

      // Every line touching one datasheet has to land on ONE draft, or the
      // last upsert would drop what the ones before it added.
      const drafts = new Map<string, { master: DecodificationMaster; group: ItemGroup | null; isNew: boolean }>();
      const draftFor = (r: Resolved): DecodificationMaster | null => {
        const key = r.master?.id ?? r.group?.id;
        if (!key) return null;
        const held = drafts.get(key);
        if (held) return held.master;
        if (r.master) {
          const copy = structuredClone(r.master);
          drafts.set(key, { master: copy, group: r.group, isNew: false });
          return copy;
        }
        if (!r.group) return null;
        const fresh = blankMaster(r.group.id, `${r.group.name} — Datasheet`);
        drafts.set(key, { master: fresh, group: r.group, isNew: true });
        return fresh;
      };

      rows.forEach((row, i) => {
        const rep = reports[i];
        const r = resolveRow(row.cells);
        const master = draftFor(r);
        if (!master) {
          failures.push({ line: i + 1, reason: 'The datasheet could not be resolved at import time.' });
          return;
        }

        const before = JSON.stringify(master);
        try {
          mergeRow(master, r);
        } catch (err) {
          failures.push({
            line: i + 1,
            reason: err instanceof Error ? err.message : 'The row could not be merged.',
          });
          return;
        }
        const changed = JSON.stringify(master) !== before;

        if (!changed) skipped += 1;
        else if (rep.action === 'update') updated += 1;
        else created += 1;
      });

      for (const { master, group, isNew } of drafts.values()) {
        upsertDecodificationMaster(master);
        // A family that had no datasheet is only unblocked once it points at
        // the one just authored (invariant R2).
        if (isNew && group) upsertItemGroup({ ...group, decodificationMasterId: master.id });
      }

      if (drafts.size) {
        addToast({
          type: 'success',
          title: 'Bulk import complete',
          message: `${drafts.size} ${drafts.size === 1 ? 'datasheet' : 'datasheets'} published — ${created} added, ${updated} updated.`,
        });
      }

      return {
        created,
        updated,
        skipped,
        failed: failures.length,
        failures,
        note: drafts.size
          ? `Published: ${[...drafts.values()].map((d) => d.master.name).join(', ')}.`
          : undefined,
      };
    },
    [resolveRow, upsertDecodificationMaster, upsertItemGroup, addToast]
  );

  return (
    <BulkPasteModal
      open={open}
      onClose={onClose}
      title="Bulk Paste from Excel — Decodification Master"
      subtitle="One line per option, the way the workbook already writes it."
      columns={columns}
      validate={validate}
      onImport={onImport}
      templateName="decodification-master-template.csv"
      instructions={
        <>
          <span className="font-semibold text-surface-700">One line per option.</span> Repeat the
          row label down every option that belongs to it — Body Material · FT1 · SS 304, then Body
          Material · FT2 · SS 316. Lines merge into the datasheet named on them: an unknown group
          is added, a known one gains the option, and a known option code is updated in place.
          Nothing the paste does not mention is changed, and each datasheet touched is published as
          a new version.
        </>
      }
    />
  );
}

/**
 * Fold one pasted line into a draft master. Mutates the draft — it is a clone
 * the importer owns, and merging a two-hundred-line workbook through immutable
 * rebuilds would copy the whole datasheet per line.
 */
function mergeRow(master: DecodificationMaster, r: Resolved): void {
  const block = ensureBlock(master, r.blockName);

  if (r.kind === 'section') {
    const n = normaliseHeader(r.label);
    const exists = block.rows.some((row) => row.kind === 'section' && normaliseHeader(row.label) === n);
    if (!exists) block.rows.push({ kind: 'section', id: uid('row'), label: r.label });
    return;
  }

  const existing = r.key
    ? block.rows.find((row) => 'key' in row && row.key === r.key)
    : block.rows.find(
        (row) => row.kind === r.kind && normaliseHeader(row.label) === normaliseHeader(r.label)
      );

  let target = existing;
  if (!target) {
    target = newRow(r);
    insertRow(block, target, r.section);
  } else {
    if (target.kind !== r.kind)
      throw new Error(`"${r.label}" is already a ${target.kind} row in this datasheet.`);
    target.label = r.label;
    if (r.note) target.note = r.note;
    if (target.kind === 'select') {
      if (r.codePosition !== null) target.codePosition = r.codePosition;
      if (r.processContact) target.processContact = r.processContact;
    }
  }

  if (!r.optionCode) return;
  if (target.kind !== 'select' && target.kind !== 'components') return;

  const hit = target.options.find((o) => o.code.toLowerCase() === r.optionCode.toLowerCase());
  const wantsDefault = r.isDefault ?? false;

  if (hit) {
    hit.label = r.optionLabel;
    if (r.isDefault !== null) hit.isDefault = r.isDefault;
    if (r.priceDelta !== null) hit.priceAdjust = { mode: 'amount', value: r.priceDelta };
    if (r.note) hit.note = r.note;
  } else if (target.kind === 'select') {
    const opt: SpecOption = {
      code: r.optionCode,
      label: r.optionLabel,
      isDefault: wantsDefault,
    };
    if (r.priceDelta !== null) opt.priceAdjust = { mode: 'amount', value: r.priceDelta };
    if (r.note) opt.note = r.note;
    target.options.push(opt);
  } else {
    const opt: ComponentOption = {
      code: r.optionCode,
      label: r.optionLabel,
      isDefault: wantsDefault,
    };
    if (r.priceDelta !== null) opt.priceAdjust = { mode: 'amount', value: r.priceDelta };
    if (r.note) opt.note = r.note;
    target.options.push(opt);
  }

  // A select holds at most one default — the same rule the datasheet viewer
  // enforces when you tick one there. Components are independent: a meter can
  // ship with both a flange set and a gasket set as standard.
  if (target.kind === 'select' && (r.isDefault ?? false)) {
    for (const o of target.options)
      if (o.code.toLowerCase() !== r.optionCode.toLowerCase()) o.isDefault = false;
  }
}

function ensureBlock(master: DecodificationMaster, name: string): SpecBlock {
  if (!name) {
    if (!master.blocks.length) master.blocks.push({ id: uid('blk'), name: master.name, rows: [] });
    return master.blocks[0];
  }
  const n = normaliseHeader(name);
  const hit = master.blocks.find((b) => normaliseHeader(b.name) === n);
  if (hit) return hit;
  const added: SpecBlock = { id: uid('blk'), name, rows: [] };
  master.blocks.push(added);
  return added;
}

function newRow(r: Resolved): SpecRow {
  const id = uid('row');
  const key = r.key || slug(r.label);
  if (r.kind === 'field')
    return { kind: 'field', id, key, label: r.label, control: 'text', note: r.note || undefined };
  if (r.kind === 'components')
    return { kind: 'components', id, label: r.label, options: [], note: r.note || undefined };
  return {
    kind: 'select',
    id,
    key,
    label: r.label,
    codePosition: r.codePosition ?? undefined,
    processContact: r.processContact ?? undefined,
    options: [],
    note: r.note || undefined,
  };
}

/**
 * Put a new row at the END of the section it names, creating the heading if the
 * datasheet has none. Appending everything to the bottom of the block instead
 * would scatter a pasted BODY group below the electricals it has nothing to do
 * with, and a datasheet nobody can scan is one nobody checks.
 */
function insertRow(block: SpecBlock, row: SpecRow, section: string): void {
  if (!section) {
    block.rows.push(row);
    return;
  }
  const n = normaliseHeader(section);
  const head = block.rows.findIndex((x) => x.kind === 'section' && normaliseHeader(x.label) === n);
  if (head === -1) {
    block.rows.push({ kind: 'section', id: uid('row'), label: section });
    block.rows.push(row);
    return;
  }
  let end = head + 1;
  while (end < block.rows.length && block.rows[end].kind !== 'section') end += 1;
  block.rows.splice(end, 0, row);
}
