import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Copy, Droplet, RotateCcw, Search, X } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { StatusBadge } from './StatusBadge';
import { useApp } from '@/context/AppContext';
import { decodeModelNo, suitabilityFlags, TRAIT_LABEL } from '@/lib/decoder';
import { composeModelNo } from '@/lib/itemCoding';
import { applyDefaults } from '@/lib/decodification';
import type { DecodificationMaster, ItemGroup, MaterialTrait, SpecRow } from '@/types';
import { classNames } from '@/lib/format';

const TRAIT_TONE: Record<MaterialTrait, string> = {
  corrosion_prone: 'border-rose-200 bg-rose-50 text-rose-700',
  chloride_sensitive: 'border-amber-200 bg-amber-50 text-amber-700',
  temperature_limited: 'border-amber-200 bg-amber-50 text-amber-700',
  brittle: 'border-amber-200 bg-amber-50 text-amber-700',
  corrosion_resistant: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  chemically_inert: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

/** Every coded option group, in model-number order. */
function codedRows(master: DecodificationMaster) {
  return master.blocks
    .flatMap((b) => b.rows)
    .flatMap((r) => (r.kind === 'select' && r.codePosition !== undefined ? [r] : []))
    .sort((a, b) => (a.codePosition ?? 0) - (b.codePosition ?? 0));
}

/**
 * Read and edit a decodification number.
 *
 * The first version only accepted a pasted number, which meant it was useless
 * unless you already had one — there was no way in. This opens on the numbers
 * already quoted plus a family picker, and once a number resolves every group
 * is a dropdown, so changing a material rewrites the number in place. Reading
 * and building are the same screen because they are the same question.
 */
export function DecodeModal({
  open,
  onClose,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  /** Opened from a line that already has a number: start on it. */
  initial?: string;
}) {
  const { itemGroups, decodificationMasters, itemCodes, quotations, salesOrders } = useApp();
  const [input, setInput] = useState(initial ?? '');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) setInput(initial ?? '');
  }, [open, initial]);

  const result = useMemo(
    () => decodeModelNo(input, itemGroups, decodificationMasters, itemCodes),
    [input, itemGroups, decodificationMasters, itemCodes]
  );

  /** Numbers already on a quotation or sales order, newest first. */
  const inUse = useMemo(() => {
    const seen = new Map<string, string>();
    const lines = [
      ...salesOrders.flatMap((s) => s.items.map((i) => ({ i, ref: s.number }))),
      ...quotations.flatMap((q) => q.items.map((i) => ({ i, ref: q.number }))),
    ];
    for (const { i, ref } of lines) {
      const no = i.decodification?.composedModelNo;
      if (no && !seen.has(no)) seen.set(no, `${i.itemCode ?? ''} · ${ref}`);
      if (seen.size >= 6) break;
    }
    return [...seen].map(([no, ref]) => ({ no, ref }));
  }, [quotations, salesOrders]);

  const familiesWithMaster = useMemo(
    () => itemGroups.filter((g) => g.decodificationMasterId && g.active),
    [itemGroups]
  );

  /** Load a family at its datasheet defaults, so there is always a way in. */
  const startFromFamily = (group: ItemGroup) => {
    const master = decodificationMasters.find((m) => m.id === group.decodificationMasterId);
    if (!master) return;
    setInput(composeModelNo(group, master, applyDefaults(master), []));
  };

  /** Changing any group rewrites the number; the input stays the single truth. */
  const setSegment = (rowKey: string, optionCode: string) => {
    if (!result.group || !result.master) return;
    const values = { ...result.values };
    if (optionCode) values[rowKey] = { optionCode };
    else delete values[rowKey];
    setInput(composeModelNo(result.group, result.master, values, result.components));
  };

  const flags = useMemo(() => {
    if (!result.master) return [];
    return suitabilityFlags(
      result.master,
      Object.entries(result.values).map(([rowKey, v]) => ({ rowKey, optionCode: v.optionCode }))
    );
  }, [result]);

  const rows: SpecRow[] = result.master ? codedRows(result.master) : [];
  const unknown = result.segments.filter((s) => s.kind === 'unknown');
  const components = result.segments.filter((s) => s.kind === 'component');

  const copy = () => {
    navigator.clipboard?.writeText(result.input).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => undefined
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Decode a model number"
      subtitle="Read a number back to the product, then change any part of it"
      size="xl"
      fitViewport
      footer={
        <>
          {result.group && (
            <Button variant="ghost" onClick={() => setInput('')}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Start over
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-surface-400" />
          <input
            autoFocus
            className="input h-11 pl-9 pr-24 font-mono text-sm"
            placeholder="Paste a number, or pick a family below"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          {input && (
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
              <button
                type="button"
                title="Copy"
                onClick={copy}
                className="rounded p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-700"
              >
                <Copy className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Clear"
                onClick={() => setInput('')}
                className="rounded p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
        {copied && <p className="-mt-2 text-xs text-emerald-700">Copied.</p>}

        {!result.group ? (
          <div className="space-y-4">
            {input.trim() && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {result.reason}
              </div>
            )}

            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-surface-500">
                Start from a family
              </div>
              <select
                className="input h-9 text-sm"
                value=""
                onChange={(e) => {
                  const g = familiesWithMaster.find((x) => x.id === e.target.value);
                  if (g) startFromFamily(g);
                }}
              >
                <option value="">Pick a product family…</option>
                {familiesWithMaster.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.prefix})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-surface-500">
                Loads that family at its datasheet defaults. Change any part from there.
              </p>
            </div>

            {inUse.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-surface-500">
                  Already quoted
                </div>
                <div className="max-h-52 divide-y divide-surface-100 overflow-y-auto rounded-lg border border-surface-200">
                  {inUse.map((x) => (
                    <button
                      key={x.no}
                      type="button"
                      onClick={() => setInput(x.no)}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-50"
                    >
                      <span className="flex-1 truncate font-mono text-[12px] text-surface-800">
                        {x.no}
                      </span>
                      <span className="whitespace-nowrap text-[11px] text-surface-400">
                        {x.ref}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-50 px-3 py-2 text-sm">
              <span className="font-medium text-surface-800">{result.group.name}</span>
              <span className="chip">{result.group.prefix}</span>
              {result.itemCode && (
                <span className="text-surface-600">
                  · {result.itemCode.code} — {result.itemCode.variantValue}
                </span>
              )}
              <span className="ml-auto">
                {unknown.length ? (
                  <StatusBadge tone="amber" label={`${unknown.length} unrecognised`} />
                ) : (
                  <StatusBadge tone="green" label="Fully decoded" />
                )}
              </span>
            </div>

            {unknown.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Not in this datasheet:{' '}
                <span className="font-mono font-medium">
                  {unknown.map((u) => u.code).join(', ')}
                </span>
                . They are dropped if you change anything below.
              </div>
            )}

            {flags.length > 0 && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Material risk on process-contact parts
                </div>
                <ul className="space-y-0.5">
                  {flags.map((f, i) => (
                    <li key={i} className="text-xs text-rose-900">
                      • {f.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Twenty coded groups used to run well past the fold; they scroll here. */}
            <div className="max-h-[min(20rem,40vh)] divide-y divide-surface-100 overflow-y-auto rounded-lg border border-surface-200">
              {rows.map((row) => {
                if (row.kind !== 'select') return null;
                const picked = result.values[row.key]?.optionCode ?? '';
                const opt = row.options.find((o) => o.code === picked);
                return (
                  <div
                    key={row.id}
                    className={classNames(
                      'grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_96px] items-center gap-3 px-3 py-1.5',
                      !picked && 'bg-surface-50/60'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] text-surface-700">{row.label}</div>
                      {picked && (
                        <div className="font-mono text-[10px] text-surface-400">{picked}</div>
                      )}
                    </div>
                    <div>
                      <select
                        className="input h-8 text-sm"
                        value={picked}
                        onChange={(e) => setSegment(row.key, e.target.value)}
                      >
                        <option value="">— not stated —</option>
                        {row.options.map((o) => (
                          <option key={o.code} value={o.code}>
                            {o.code} — {o.label}
                          </option>
                        ))}
                      </select>
                      {opt?.traits?.length ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {opt.traits.map((t) => (
                            <span
                              key={t}
                              className={classNames(
                                'rounded border px-1.5 py-0.5 text-[10px] font-medium',
                                TRAIT_TONE[t]
                              )}
                            >
                              {TRAIT_LABEL[t]}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="text-right">
                      {row.processContact === 'process_contact' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-blue-700">
                          <Droplet className="h-3 w-3" /> Process contact
                        </span>
                      ) : row.processContact === 'non_process_contact' ? (
                        <span className="text-[11px] text-surface-400">Non-process contact</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {components.length > 0 && (
              <div className="rounded-lg border border-surface-200 px-3 py-2">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-surface-500">
                  Supplied with
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {components.map((c) => (
                    <span key={c.code} className="chip text-[11px]">
                      {c.optionLabel}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <p className="text-xs text-surface-500">
              {Object.keys(result.values).length} of {rows.length} groups stated. Changing any
              of them rewrites the number above.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
