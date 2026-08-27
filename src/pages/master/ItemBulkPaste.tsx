import { useCallback, useMemo } from 'react';
import type { GoodsType, ItemCode, ItemGroup } from '@/types';
import { BulkPasteModal } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { hsnForItem } from '@/lib/hsn';
import { UNITS } from '@/lib/labels';
import { canReleaseItemCode, composeItemName, variantOptions } from '@/lib/itemCoding';
import { describeVariant } from '@/lib/size';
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
 * Item Master — bulk paste.
 *
 * A price revision arrives as a spreadsheet of two hundred codes, and a new
 * family arrives as a size list. Both are the same shape of work: many records,
 * each trivial, all of them currently typed one modal at a time. The single
 * Add / Edit form stays exactly as it is — this is the same rules applied to a
 * grid rather than to a form.
 *
 * The rules are the master's own, not a relaxed copy for imports:
 *
 *   R2 — a code can only be released into a family whose datasheet is active.
 *   R3 — the code itself is never pasted. Item Code on a line means UPDATE the
 *        record that already carries it; blank means release a new one, and the
 *        group's own sequence decides its number.
 *   R5 — one code per position on the family's axis, checked against the
 *        catalogue AND against the rest of the paste, since a sheet listing
 *        DN50 twice would otherwise create it twice.
 */

const GOODS_OPTIONS = [
  { value: 'finished', label: 'Finished' },
  { value: 'semi_finished', label: 'Semi-finished' },
];

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export function ItemBulkPaste({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    itemCodes,
    itemGroups,
    decodificationMasters,
    hsn,
    upsertItemCode,
    releaseItemCodes,
    addToast,
  } = useApp();

  const columns: BulkColumn[] = useMemo(
    () => [
      {
        key: 'code',
        label: 'Item Code',
        width: '116px',
        hint: 'Leave blank to release a new code. Fill it to update that record.',
        aliases: ['itemcode', 'code', 'sku', 'partno', 'partnumber'],
        example: '',
      },
      {
        key: 'itemGroup',
        label: 'Item Group',
        required: true,
        width: '180px',
        hint: 'Family name or code prefix — VTFM, Vortex Flowmeter.',
        aliases: ['group', 'family', 'productfamily', 'itemgroupname', 'prefix'],
        options: itemGroups.map((g) => ({ value: g.name, label: `${g.name} (${g.prefix})` })),
        example: itemGroups[0]?.name ?? 'Vortex Flowmeter',
      },
      {
        key: 'variantValue',
        label: 'Variant / Size',
        required: true,
        width: '140px',
        hint: "This code's position on its family's axis — DN50, 0 to 50 Bar.",
        aliases: ['variant', 'size', 'linesize', 'range', 'length', 'variantvalue'],
        example: 'DN50',
      },
      {
        key: 'name',
        label: 'Item Name',
        required: true,
        width: '220px',
        hint: 'Left blank, it is composed from the family and the variant.',
        aliases: ['name', 'description', 'itemname', 'itemdescription'],
        example: 'Vortex Flowmeter DN50',
      },
      {
        key: 'goodsType',
        label: 'Goods Type',
        width: '124px',
        aliases: ['goods', 'type', 'finished', 'goodstype'],
        options: GOODS_OPTIONS,
        example: 'Finished',
      },
      {
        key: 'hsnCode',
        label: 'HSN Code',
        required: true,
        width: '104px',
        aliases: ['hsn', 'hsncode', 'hsnsac'],
        example: hsn[0]?.code ?? '90261010',
      },
      {
        key: 'unit',
        label: 'Unit',
        width: '86px',
        aliases: ['uom', 'unitofmeasure'],
        options: UNITS.map((u) => ({ value: u, label: u })),
        example: 'Nos',
      },
      {
        key: 'unitPrice',
        label: 'Unit Price',
        required: true,
        width: '110px',
        hint: 'Rupees. ₹ signs and thousands separators are read.',
        aliases: ['price', 'rate', 'listprice', 'unitprice', 'amount'],
        example: '48500',
      },
      {
        key: 'active',
        label: 'Active',
        width: '86px',
        aliases: ['status', 'isactive', 'enabled'],
        options: YES_NO,
        example: 'Yes',
      },
    ],
    [itemGroups, hsn]
  );

  const byCode = useMemo(
    () => new Map(itemCodes.map((c) => [c.code.trim().toUpperCase(), c])),
    [itemCodes]
  );
  const groupById = useMemo(() => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);
  const hsnCodes = useMemo(
    () => new Set(hsn.filter((h) => h.active).map((h) => h.code.trim().toLowerCase())),
    [hsn]
  );

  /** A family named however the sheet names it — title, prefix or model head. */
  const resolveGroup = useCallback(
    (text: string): ItemGroup | null => {
      const n = normaliseHeader(text);
      if (!n) return null;
      return (
        itemGroups.find((g) => normaliseHeader(g.name) === n) ??
        itemGroups.find((g) => normaliseHeader(g.prefix) === n) ??
        itemGroups.find((g) => normaliseHeader(g.modelPrefix) === n) ??
        itemGroups.find((g) => g.id === text.trim()) ??
        null
      );
    },
    [itemGroups]
  );

  /** Everything a row resolves to before its verdict is written. */
  type Resolved = {
    existing: ItemCode | undefined;
    group: ItemGroup | null;
    variant: string;
    name: string;
    goodsType: GoodsType;
    hsnCode: string;
    unit: string;
    unitPrice: number | null;
    active: boolean;
    /** Set where the cell said something that is not a value at all. */
    cellErrors: Record<string, string>;
    cellWarnings: Record<string, string>;
  };

  const resolveRow = useCallback(
    (cells: Record<string, string>): Resolved => {
      const cellErrors: Record<string, string> = {};
      const cellWarnings: Record<string, string> = {};

      const codeText = (cells.code ?? '').trim();
      const existing = codeText ? byCode.get(codeText.toUpperCase()) : undefined;
      if (codeText && !existing)
        cellErrors.code = `No item code "${codeText}" exists. Clear this cell to release a new code instead.`;

      // On an update the family is fixed by the record — the sheet's own Item
      // Group column is only a label at that point, never a re-assignment.
      const groupText = (cells.itemGroup ?? '').trim();
      const group = existing
        ? groupById.get(existing.itemGroupId) ?? null
        : resolveGroup(groupText);
      if (existing && groupText) {
        const stated = resolveGroup(groupText);
        if (stated && stated.id !== existing.itemGroupId)
          cellWarnings.itemGroup = `${existing.code} belongs to ${group?.name ?? 'another family'} — a released code cannot change family, so this column is ignored.`;
      }

      // A sheet names the size however the person reading it does — 'DN25',
      // 'DN25 (25 mm)' off the screen, or the option code. The catalogue stores
      // exactly one of those, and a variant stored in any other spelling is a
      // duplicate the collision rules cannot see, so a family whose axis comes
      // from its datasheet resolves the cell back to the option's own label.
      const variantText = (cells.variantValue ?? '').trim();
      let variant = variantText;
      if (group && variantText) {
        const master =
          decodificationMasters.find((m) => m.id === group.decodificationMasterId) ?? null;
        const opts = variantOptions(group, master);
        if (opts) {
          const v = variantText.toLowerCase();
          const hit =
            opts.find((o) => o.label.trim().toLowerCase() === v) ??
            opts.find((o) => o.code.trim().toLowerCase() === v) ??
            opts.find((o) => describeVariant(group, o.label).trim().toLowerCase() === v) ??
            null;
          if (hit) variant = hit.label;
          else
            cellErrors.variantValue = `${group.variantAxis.label} "${variantText}" is not on ${group.name}'s datasheet. Try ${opts
              .slice(0, 4)
              .map((o) => o.label)
              .join(', ')}${opts.length > 4 ? '…' : ''}.`;
        } else if (group.variantAxis.kind === 'size') {
          // An unbound size axis stores 'DN25'; the list and the CSV export
          // both SHOW 'DN25 (25 mm)'. Someone copying rows off the screen back
          // into a paste must not end up creating a second DN25 spelt long.
          const stripped = variantText.replace(/\s*\([^()]*\)\s*$/, '').trim();
          if (
            stripped &&
            stripped !== variantText &&
            describeVariant(group, stripped).trim().toLowerCase() === variantText.toLowerCase()
          )
            variant = stripped;
        }
      }
      const nameText = (cells.name ?? '').trim();
      const name = nameText || (group && variant ? composeItemName(group, variant) : '');
      if (!nameText && name)
        cellWarnings.name = 'Composed from the family and the variant.';

      const goodsText = (cells.goodsType ?? '').trim();
      const goodsMatch = goodsText ? matchOption(goodsText, GOODS_OPTIONS) : null;
      if (goodsText && !goodsMatch)
        cellErrors.goodsType = `"${goodsText}" is neither Finished nor Semi-finished.`;
      const goodsType = (goodsMatch ?? existing?.goodsType ?? 'finished') as GoodsType;

      const hsnCode = (cells.hsnCode ?? '').trim();
      if (hsnCode && !hsnCodes.has(hsnCode.toLowerCase()))
        cellWarnings.hsnCode = `${hsnCode} is not an active code in the HSN master.`;

      const unitText = (cells.unit ?? '').trim();
      const unit = unitText || existing?.unit || 'Nos';
      if (unitText && !UNITS.some((u) => u.toLowerCase() === unitText.toLowerCase()))
        cellWarnings.unit = `${unitText} is not one of the standard units.`;

      const priceText = (cells.unitPrice ?? '').trim();
      let unitPrice: number | null = null;
      if (priceText) {
        const n = parseNumberCell(priceText);
        if (n === null) cellErrors.unitPrice = `"${priceText}" is not a number.`;
        else unitPrice = n;
      } else if (existing) unitPrice = existing.unitPrice;

      const activeText = (cells.active ?? '').trim();
      const activeBool = activeText ? parseBoolCell(activeText) : null;
      if (activeText && activeBool === null)
        cellErrors.active = `"${activeText}" is not a yes or a no.`;
      const active = activeBool ?? existing?.active ?? true;

      return {
        existing,
        group,
        variant,
        name,
        goodsType,
        hsnCode,
        unit,
        unitPrice,
        active,
        cellErrors,
        cellWarnings,
      };
    },
    [byCode, groupById, hsnCodes, resolveGroup, decodificationMasters]
  );

  const validate = useCallback(
    (rows: BulkRow[]): BulkReport[] => {
      const resolved = rows.map((r) => resolveRow(r.cells));

      // Collisions inside the paste itself. Both sides are flagged: with only
      // the second marked, the row you would correct is the one that reads
      // fine, and the sheet keeps looking half-right.
      const codeCount = new Map<string, number>();
      const variantCount = new Map<string, number>();
      for (const r of resolved) {
        if (r.existing) codeCount.set(r.existing.code, (codeCount.get(r.existing.code) ?? 0) + 1);
        // Only rows that would RELEASE a code count here. A row updating the
        // record that already owns the variant is not competing for it — the
        // catalogue rule below flags whichever row is trying to take it, and
        // flagging the owner too would send you to correct the row that reads
        // right.
        if (r.group && r.variant && !r.existing) {
          const k = `${r.group.id}|${r.variant.toLowerCase()}`;
          variantCount.set(k, (variantCount.get(k) ?? 0) + 1);
        }
      }

      return rows.map((row, i) => {
        const r = resolved[i];
        const errors: Record<string, string> = { ...r.cellErrors };
        const warnings: Record<string, string> = { ...r.cellWarnings };

        if (!r.existing && !(row.cells.code ?? '').trim()) {
          if (!(row.cells.itemGroup ?? '').trim()) errors.itemGroup = 'Item group is required.';
          else if (!r.group)
            errors.itemGroup = `No item group matches "${row.cells.itemGroup.trim()}".`;
          else {
            const release = canReleaseItemCode(r.group, decodificationMasters);
            if (!release.ok) errors.itemGroup = `${r.group.name}: ${release.reason}`;
          }
        }

        if (!r.variant) errors.variantValue = 'Variant is required.';
        else if (r.group) {
          const axis = r.group.variantAxis.label.toLowerCase();
          const clash = itemCodes.some(
            (c) =>
              c.itemGroupId === r.group?.id &&
              c.id !== r.existing?.id &&
              c.variantValue.trim().toLowerCase() === r.variant.toLowerCase()
          );
          if (clash)
            errors.variantValue = `${r.group.name} already has a code for ${axis} ${r.variant}.`;
          else if (
            !r.existing &&
            (variantCount.get(`${r.group.id}|${r.variant.toLowerCase()}`) ?? 0) > 1
          )
            errors.variantValue = `This paste lists ${axis} ${r.variant} for ${r.group.name} more than once.`;
        }

        if (r.existing && (codeCount.get(r.existing.code) ?? 0) > 1)
          errors.code = `${r.existing.code} appears on more than one row of this paste.`;

        if (!r.name) errors.name = 'Item name is required.';
        if (!r.hsnCode) errors.hsnCode = 'HSN code is required.';
        if (r.unitPrice === null && !errors.unitPrice) errors.unitPrice = 'Unit price is required.';
        else if (r.unitPrice !== null && r.unitPrice <= 0 && !errors.unitPrice)
          errors.unitPrice = 'Unit price must be greater than 0.';

        if (Object.keys(errors).length)
          return { action: 'error', errors, warnings };

        if (r.existing) {
          const changed =
            r.existing.variantValue.trim() !== r.variant ||
            r.existing.name !== r.name ||
            r.existing.goodsType !== r.goodsType ||
            r.existing.hsnCode !== r.hsnCode ||
            r.existing.unit !== r.unit ||
            r.existing.unitPrice !== r.unitPrice ||
            r.existing.active !== r.active;
          return {
            action: changed ? 'update' : 'skip',
            errors,
            warnings,
            note: changed
              ? `Updates ${r.existing.code}.`
              : `${r.existing.code} already reads exactly this.`,
          };
        }

        return {
          action: 'create',
          errors,
          warnings,
          note: `Releases a new code in ${r.group?.name ?? 'the family'}.`,
        };
      });
    },
    [resolveRow, itemCodes, decodificationMasters]
  );

  const onImport = useCallback(
    (rows: BulkRow[], reports: BulkReport[]): BulkSummary => {
      const drafts: Omit<ItemCode, 'id' | 'code'>[] = [];
      const failures: { line: number; reason: string }[] = [];
      let updated = 0;
      let skipped = 0;

      rows.forEach((row, i) => {
        const rep = reports[i];
        const r = resolveRow(row.cells);
        if (rep.action === 'skip') {
          skipped += 1;
          return;
        }
        if (rep.action === 'update' && r.existing) {
          // id, code, family and datasheet are immutable on a released code —
          // the same fields the single Edit form leaves alone.
          upsertItemCode({
            ...r.existing,
            variantValue: r.variant,
            name: r.name,
            goodsType: r.goodsType,
            hsnId: hsnForItem({ hsnCode: r.hsnCode }, hsn)?.id,
            hsnCode: r.hsnCode,
            unit: r.unit,
            unitPrice: r.unitPrice as number,
            active: r.active,
          });
          updated += 1;
          return;
        }
        if (!r.group?.decodificationMasterId) {
          failures.push({ line: i + 1, reason: 'The family lost its datasheet before the import ran.' });
          return;
        }
        drafts.push({
          itemGroupId: r.group.id,
          decodificationMasterId: r.group.decodificationMasterId,
          variantValue: r.variant,
          goodsType: r.goodsType,
          name: r.name,
          hsnId: hsnForItem({ hsnCode: r.hsnCode }, hsn)?.id,
          hsnCode: r.hsnCode,
          unit: r.unit,
          unitPrice: r.unitPrice as number,
          active: r.active,
        });
      });

      const created = drafts.length ? releaseItemCodes(drafts) : [];

      if (created.length || updated) {
        addToast({
          type: 'success',
          title: 'Bulk import complete',
          message: `${created.length} released, ${updated} updated.`,
        });
      }

      return {
        created: created.length,
        updated,
        skipped,
        failed: failures.length,
        failures,
        note: created.length
          ? `New codes: ${created.map((c) => c.code).join(', ')}.`
          : undefined,
      };
    },
    [resolveRow, upsertItemCode, releaseItemCodes, addToast]
  );

  return (
    <BulkPasteModal
      open={open}
      onClose={onClose}
      title="Bulk Paste from Excel — Item Master"
      subtitle="Paste a block of rows, map the columns, fix what is flagged, then import."
      columns={columns}
      validate={validate}
      onImport={onImport}
      templateName="item-master-template.csv"
      instructions={
        <>
          <span className="font-semibold text-surface-700">Leave Item Code blank to create.</span>{' '}
          A blank code releases a new item in that family and takes the next number in its series;
          filling it in updates that record instead, keeping its family and datasheet. Standard
          configuration overrides are not part of a paste — set those on the item itself.
        </>
      }
    />
  );
}
