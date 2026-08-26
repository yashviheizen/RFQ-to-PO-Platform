import { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Button, Modal, ModelNo, StatusBadge } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import type { ItemGroup, SpecOption } from '@/types';
import { nextItemCode } from '@/lib/itemCoding';
import { describeVariant } from '@/lib/size';
import { itemModelNo, varyingSegments } from '@/lib/decodification';
import { classNames, formatINR } from '@/lib/format';
import {
  formatBound,
  LIMITATION_LABEL,
  LIMITATION_RANK,
  LIMITATION_TONE,
} from '@/lib/limitations';

type Tab = 'items' | 'datasheet' | 'rules';

/**
 * Every tab scrolls inside this well instead of growing the dialog: a 46-row
 * datasheet no longer pushes the modal several screens tall — the rows scroll
 * under their own pinned header. The cap is about nine or ten rows, and short
 * tabs still shrink to fit rather than leaving an empty box. 55vh keeps the
 * whole dialog on screen on a laptop.
 */
const WELL = 'max-h-[min(22rem,55vh)] overflow-y-auto';

/**
 * Everything about one product family in a single view — its released item
 * codes, the datasheet they all inherit, and the rules that govern selling
 * them. Previously these lived on three separate pages.
 */
export function FamilyOverview({
  group,
  onClose,
  onEditMaster,
  onAddItem,
}: {
  group: ItemGroup | null;
  onClose: () => void;
  onEditMaster?: (groupId: string) => void;
  onAddItem?: (groupId: string) => void;
}) {
  const { itemCodes, decodificationMasters, itemCategories, productLimitations, itemGroups } =
    useApp();
  const [tab, setTab] = useState<Tab>('items');

  const master = useMemo(
    () =>
      group?.decodificationMasterId
        ? decodificationMasters.find((m) => m.id === group.decodificationMasterId) ?? null
        : null,
    [group, decodificationMasters]
  );

  const codes = useMemo(
    () => (group ? itemCodes.filter((c) => c.itemGroupId === group.id) : []),
    [group, itemCodes]
  );

  /** Which segment separates one released code from another in this family. */
  const varying = useMemo(
    () =>
      group && master
        ? varyingSegments(codes.map((c) => itemModelNo(group, master, c)))
        : new Set<number>(),
    [group, master, codes]
  );

  const rules = useMemo(
    () =>
      group
        ? productLimitations
            .filter(
              (l) =>
                l.itemGroupId === group.id ||
                (l.itemCodeId !== undefined && codes.some((c) => c.id === l.itemCodeId))
            )
            .sort((a, b) => LIMITATION_RANK[a.kind] - LIMITATION_RANK[b.kind])
        : [],
    [group, productLimitations, codes]
  );

  if (!group) return null;

  const finished = codes.filter((c) => c.goodsType === 'finished');
  const semi = codes.filter((c) => c.goodsType === 'semi_finished');
  const category = itemCategories.find((c) => c.id === group.categoryId);
  const companion = group.companionGroupId
    ? itemGroups.find((g) => g.id === group.companionGroupId)
    : null;

  const rowCount = master?.blocks.reduce((n, b) => n + b.rows.length, 0) ?? 0;
  const optionCount =
    master?.blocks.reduce(
      (n, b) =>
        n +
        b.rows.reduce(
          (m, r) => m + (r.kind === 'select' || r.kind === 'components' ? r.options.length : 0),
          0
        ),
      0
    ) ?? 0;

  const TABS: { key: Tab; label: string; count: number }[] = [
    { key: 'items', label: 'Item codes', count: codes.length },
    { key: 'datasheet', label: 'Datasheet', count: rowCount },
    { key: 'rules', label: 'Rules', count: rules.length },
  ];

  return (
    <Modal
      open={!!group}
      onClose={onClose}
      title={group.name}
      subtitle={`${category?.name ?? '—'} · ${group.prefix} series · next ${nextItemCode(group)}`}
      size="xl"
      fitViewport
    >
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-surface-50 px-3 py-1.5 text-[12px]">
        <span className="text-surface-600">
          <b className="text-surface-800">{finished.length}</b> finished
        </span>
        {semi.length > 0 && (
          <span className="text-surface-600">
            · <b className="text-surface-800">{semi.length}</b> semi-finished
          </span>
        )}
        <span className="text-surface-400">·</span>
        <span className="text-surface-600">
          One code per{' '}
          <b className="text-surface-800">{group.variantAxis.label.toLowerCase()}</b>
          <span className="text-surface-400">
            {group.variantAxis.masterKey ? ' (from datasheet)' : ' (typed)'}
          </span>
        </span>
        <span className="text-surface-400">·</span>
        <span className="text-surface-600">
          Model prefix <span className="font-mono text-surface-800">{group.modelPrefix}</span>
        </span>
        {companion && (
          <>
            <span className="text-surface-400">·</span>
            <span className="chip">Quoted with {companion.name}</span>
          </>
        )}
        {!master && <StatusBadge tone="amber" label="No datasheet authored" />}
      </div>

      <div className="mb-2 flex gap-1 border-b border-surface-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={classNames(
              '-mb-px border-b-2 px-3 py-1.5 text-[13px]',
              tab === t.key
                ? 'border-brand-500 font-medium text-brand-700'
                : 'border-transparent text-surface-500 hover:text-surface-700'
            )}
          >
            {t.label} <span className="ml-1 text-xs text-surface-400">{t.count}</span>
          </button>
        ))}
      </div>

      {tab === 'items' && (
        <div>
          {codes.length === 0 ? (
            <p className="py-6 text-center text-sm text-surface-500">
              No item codes released yet for this family.
            </p>
          ) : (
            <div className={classNames(WELL, 'rounded-lg border border-surface-200')}>
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wide text-surface-500">
                  <tr>
                    {[
                      { label: 'Code', align: 'text-left' },
                      { label: group.variantAxis.label, align: 'text-left' },
                      { label: 'Decodification No.', align: 'text-left' },
                      { label: 'Goods', align: 'text-left' },
                      { label: 'Unit Price', align: 'text-right' },
                      { label: 'Status', align: 'text-left' },
                    ].map((h) => (
                      <th
                        key={h.label}
                        className={classNames(
                          // Sticky sits on the cells rather than the <thead>: a
                          // collapsed-border table leaves a sliver of the
                          // scrolled row showing above a sticky <thead>.
                          'sticky top-0 z-10 bg-surface-50 px-3 py-2 shadow-[inset_0_-1px_0_#e5e5e2]',
                          h.align
                        )}
                      >
                        {h.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100">
                  {codes.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-1.5 font-medium text-surface-800">{c.code}</td>
                      <td className="px-3 py-1.5 text-surface-700">{describeVariant(group, c.variantValue)}</td>
                      <td className="px-3 py-1.5">
                        {master ? (
                          <ModelNo value={itemModelNo(group, master, c)} varying={varying} />
                        ) : (
                          <span className="text-surface-300">—</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <StatusBadge
                          tone={c.goodsType === 'finished' ? 'green' : 'amber'}
                          label={c.goodsType === 'finished' ? 'Finished' : 'Semi-finished'}
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right text-surface-800">
                        {formatINR(c.unitPrice)}
                      </td>
                      <td className="px-3 py-1.5">
                        <StatusBadge
                          tone={c.active ? 'green' : 'gray'}
                          label={c.active ? 'Active' : 'Inactive'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {onAddItem && (
            <Button
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={() => onAddItem(group.id)}
            >
              <Plus className="mr-1 h-3 w-3" /> Add a size to this family
            </Button>
          )}
        </div>
      )}

      {tab === 'datasheet' && (
        <div>
          {!master ? (
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              This family has no datasheet yet, so it cannot release item codes.
            </p>
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm text-surface-600">
                  {master.name} · v{master.version} · {rowCount} rows · {optionCount} options
                </span>
                {onEditMaster && (
                  <Button size="sm" variant="secondary" onClick={() => onEditMaster(group.id)}>
                    <Pencil className="mr-1 h-3 w-3" /> Edit datasheet
                  </Button>
                )}
              </div>
              <div className={classNames(WELL, 'rounded-lg border border-surface-200')}>
                {master.blocks.map((b) => (
                  <div key={b.id} className="border-t border-surface-200 first:border-t-0">
                    {master.blocks.length > 1 && (
                      <h4 className="sticky top-0 z-20 border-b border-surface-200 bg-white px-3 py-1.5 text-sm font-semibold text-surface-800">
                        {b.name}
                      </h4>
                    )}
                    <div className="divide-y divide-surface-100">
                      {b.rows.map((row) => {
                        if (row.kind === 'section')
                          return (
                            <div
                              key={row.id}
                              className={classNames(
                                // Pinned under the block name so you always know
                                // which part of the sheet you are looking at.
                                'sticky z-10 bg-surface-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-surface-500',
                                master.blocks.length > 1 ? 'top-[34px]' : 'top-0'
                              )}
                            >
                              {row.label}
                            </div>
                          );
                        if (row.kind === 'field')
                          return (
                            <div
                              key={row.id}
                              className="flex items-center justify-between px-3 py-1.5 text-sm"
                            >
                              <span className="text-surface-700">{row.label}</span>
                              <span className="text-surface-500">
                                {row.control === 'boolean' ? 'Yes / No' : row.defaultValue || '—'}
                              </span>
                            </div>
                          );
                        return (
                          <div key={row.id} className="px-3 py-1.5">
                            <div className="mb-1 flex items-center gap-2 text-sm text-surface-700">
                              <span>{row.label}</span>
                              {row.kind === 'components' && (
                                <span className="chip text-[11px]">components</span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {row.options.map((o: SpecOption) => (
                                <span
                                  key={o.code}
                                  className={classNames(
                                    'chip text-[11px]',
                                    o.isDefault && 'ring-1 ring-brand-400'
                                  )}
                                >
                                  <span className="font-medium">{o.code}</span> — {o.label}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'rules' && (
        <>
          {rules.length === 0 ? (
            <p className="py-6 text-center text-sm text-surface-500">
              No limitations or restrictions recorded for this family.
            </p>
          ) : (
            <div className={classNames(WELL, 'space-y-2 pr-1')}>
              {rules.map((r) => (
                <div key={r.id} className="rounded-lg border border-surface-200 p-3">
                  <div className="mb-1 flex items-center gap-2">
                    <StatusBadge tone={LIMITATION_TONE[r.kind]} label={LIMITATION_LABEL[r.kind]} />
                    <span className="font-medium text-surface-800">{r.title}</span>
                    {!r.active && <StatusBadge tone="gray" label="Retired" />}
                  </div>
                  {r.detail !== r.title && <p className="text-sm text-surface-600">{r.detail}</p>}
                  {(r.parameter || r.suggestedAlternative || formatBound(r)) && (
                    <p className="mt-1 text-xs text-surface-500">
                      {r.parameter && <>Parameter: {r.parameter}. </>}
                      {formatBound(r) && <>Bound: {formatBound(r)}. </>}
                      {r.suggestedAlternative && <>Alternative: {r.suggestedAlternative}</>}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
