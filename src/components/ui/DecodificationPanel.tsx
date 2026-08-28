import { useMemo, useState } from 'react';
import type {
  ComponentOption,
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  LineDecodification,
  SpecValue,
} from '@/types';
import { AlertTriangle, Droplet, Lock, ScanSearch } from 'lucide-react';
import {
  activeRules,
  applyRulesOnChange,
  componentDefaults,
  componentRows,
  initLineDecodification,
  isStale,
  recompose,
} from '@/lib/decodification';
import { processContactParts, suitabilityFlags } from '@/lib/decoder';
import { computeLinePrice, formatPriceAdjust } from '@/lib/pricing';
import { classNames, formatINR } from '@/lib/format';
import { Button } from './Button';
import { DecodeModal } from './DecodeModal';

/**
 * The decodification menu on a quotation / sales-order line. Renders the
 * master's rows as controls bound to the line's own selections — the master
 * itself is never written to from here (invariant R7) — and recomposes the
 * decodification number on every change.
 */
export function DecodificationPanel({
  group,
  master,
  value,
  onChange,
  readOnly,
  item,
}: {
  group: ItemGroup;
  master: DecodificationMaster;
  value: LineDecodification;
  onChange: (next: LineDecodification) => void;
  readOnly?: boolean;
  /** The item code this line was picked from; it pins the group's axis. */
  item?: ItemCode | null;
}) {
  // The axis is settled by the item code — a code for 0 to 50 Bar cannot carry
  // a line that says 400 Bar. Changing it means picking a different code.
  const pinnedKey = item ? group.variantAxis.masterKey : undefined;

  // What the line has chosen on every group that touches the medium, and which
  // of those materials carry a service risk. This is the check that stops mild
  // steel going out on an acid line.
  const chosen = Object.entries(value.values)
    .filter(([, v]) => v.optionCode)
    .map(([rowKey, v]) => ({ rowKey, optionCode: v.optionCode as string }));
  const contactParts = processContactParts(master, chosen);
  const risks = suitabilityFlags(master, chosen);
  const [decoding, setDecoding] = useState(false);

  // What the build costs against the item code's list price. Only options
  // taken over the code's own released build are charged.
  const pricing = useMemo(
    () => computeLinePrice(group, master, item, value),
    [group, master, item, value]
  );
  const setValue = (key: string, patch: SpecValue) => {
    const merged = { ...value.values, [key]: { ...value.values[key], ...patch } };
    // A change can drive another field's default (cage MOC decides scale MOC).
    const { values: ruled } = applyRulesOnChange(master, merged, key);
    onChange(recompose(group, master, { ...value, values: ruled }));
  };

  const patchLine = (components: LineDecodification['components']) =>
    onChange(recompose(group, master, { ...value, components }));

  const toggleComponent = (opt: ComponentOption) =>
    patchLine(
      value.components.some((c) => c.code === opt.code)
        ? value.components.filter((c) => c.code !== opt.code)
        : [
            ...value.components,
            {
              code: opt.code,
              quantity: opt.quantity ?? 1,
              values: componentDefaults(opt),
            },
          ]
    );

  const setComponentQty = (code: string, quantity: number) =>
    patchLine(value.components.map((c) => (c.code === code ? { ...c, quantity } : c)));

  const setComponentValue = (code: string, key: string, patch: SpecValue) =>
    patchLine(
      value.components.map((c) =>
        c.code === code ? { ...c, values: { ...c.values, [key]: { ...c.values[key], ...patch } } } : c
      )
    );

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-surface-50 px-3 py-2">
        <div className="flex items-start justify-between gap-2">
          <span className="text-[11px] uppercase tracking-wide text-surface-500">
            Decodification No.
          </span>
          <button
            type="button"
            title="Read this number back part by part"
            onClick={() => setDecoding(true)}
            className="-mt-0.5 inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-surface-500 hover:bg-surface-200 hover:text-surface-800"
          >
            <ScanSearch className="h-3.5 w-3.5" /> Explain
          </button>
        </div>
        <div className="break-all font-mono text-sm text-surface-800">
          {value.composedModelNo}
        </div>
      </div>

      <DecodeModal
        open={decoding}
        initial={value.composedModelNo}
        onClose={() => setDecoding(false)}
      />

      {isStale(value, master) && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
          <span className="text-amber-800">
            Master updated to v{master.version}; this line uses v{value.masterVersion}.
          </span>
          {!readOnly && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onChange(initLineDecodification(group, master, item))}
            >
              Refresh from master
            </Button>
          )}
        </div>
      )}

      {/* Itemised, so a configured price can be checked rather than taken on
          trust. Absent when nothing chosen departs from the code's own build. */}
      {pricing && pricing.adjustments.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-emerald-200 bg-emerald-50/60">
          <div className="flex items-center justify-between px-3 py-1.5 text-xs text-emerald-900">
            <span>List price</span>
            <span className="font-mono tabular-nums">{formatINR(pricing.base)}</span>
          </div>
          {pricing.adjustments.map((a) => (
            <div
              key={`${a.key}-${a.detail}`}
              className="flex items-center justify-between gap-2 border-t border-emerald-100 px-3 py-1.5 text-xs text-emerald-900"
            >
              <span className="min-w-0 truncate" title={a.note ?? `${a.label} — ${a.detail}`}>
                {a.detail} <span className="font-mono text-emerald-700">{formatPriceAdjust(a)}</span>
              </span>
              <span className="flex-none font-mono tabular-nums">{formatINR(a.amount)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between border-t border-emerald-200 bg-emerald-100/60 px-3 py-1.5 text-xs font-semibold text-emerald-900">
            <span>Configured unit price</span>
            <span className="font-mono tabular-nums">{formatINR(pricing.suggested)}</span>
          </div>
        </div>
      )}

      {risks.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            Check the service
          </div>
          <ul className="space-y-0.5">
            {risks.map((r, i) => (
              <li key={i} className="text-xs text-rose-900">
                • {r.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {contactParts.length > 0 && (
        <div className="rounded-lg border border-surface-200 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-surface-500">
            <Droplet className="h-3.5 w-3.5 text-blue-500" />
            Process contact parts ({contactParts.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {contactParts.map((w) => (
              <span key={w.rowLabel} className="chip text-[11px]" title={w.rowLabel}>
                {w.rowLabel.replace(/\s*MOC$/i, '')}:{' '}
                <span className="font-medium text-surface-800">{w.optionLabel}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {activeRules(master, value.values).length > 0 && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-blue-700">
            Applied defaults
          </div>
          <ul className="space-y-0.5">
            {activeRules(master, value.values).map((r) => (
              <li key={r.id} className="text-xs text-blue-900">
                • {r.note}
              </li>
            ))}
          </ul>
        </div>
      )}

      {master.blocks.map((block) => (
        <div key={block.id}>
          {master.blocks.length > 1 && (
            <h4 className="mb-2 text-sm font-semibold text-surface-800">{block.name}</h4>
          )}
          {block.rows.map((row) => {
            if (row.kind === 'section')
              return (
                <div
                  key={row.id}
                  className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-surface-500"
                >
                  {row.label}
                </div>
              );

            if (row.kind === 'components')
              return (
                <div key={row.id} className="mb-3">
                  <div className="mb-1 text-xs font-medium text-surface-600">{row.label}</div>
                  <div className="space-y-1.5">
                    {row.options.map((o) => {
                      const picked = value.components.find((c) => c.code === o.code);
                      const subRows = componentRows(o);
                      return (
                        <div
                          key={o.code}
                          className={classNames(
                            'rounded-lg border px-2.5 py-2',
                            picked ? 'border-brand-300 bg-brand-50/40' : 'border-surface-200'
                          )}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={readOnly}
                              checked={!!picked}
                              onChange={() => toggleComponent(o)}
                              className="h-3.5 w-3.5"
                            />
                            <span className="flex-1 text-sm text-surface-800">
                              {o.label}
                              {o.priceAdjust && !o.isDefault && (
                                <span
                                  title="Charged per unit supplied"
                                  className="ml-1.5 font-mono text-[11px] font-semibold text-emerald-700"
                                >
                                  {formatPriceAdjust(o.priceAdjust)}
                                </span>
                              )}
                            </span>
                            {picked && (
                              <input
                                type="number"
                                min={1}
                                disabled={readOnly}
                                value={picked.quantity}
                                onChange={(e) =>
                                  setComponentQty(o.code, Math.max(1, Number(e.target.value)))
                                }
                                className="input h-7 w-16 text-sm"
                              />
                            )}
                            {picked && (
                              <span className="text-[11px] text-surface-500">
                                {o.unit ?? 'Nos'}
                              </span>
                            )}
                          </div>

                          {/* The component's own attributes, as the datasheet states them. */}
                          {picked && subRows.length > 0 && (
                            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-surface-200 pt-2">
                              {subRows.map((sr) => {
                                if (sr.kind !== 'field' && sr.kind !== 'select') return null;
                                return (
                                  <label key={sr.id} className="block">
                                    <span className="mb-0.5 block text-[11px] text-surface-500">
                                      {sr.label}
                                    </span>
                                    {sr.kind === 'select' ? (
                                      <select
                                        disabled={readOnly}
                                        className="input h-7 text-sm"
                                        value={picked.values[sr.key]?.optionCode ?? ''}
                                        onChange={(e) =>
                                          setComponentValue(o.code, sr.key, {
                                            optionCode: e.target.value,
                                          })
                                        }
                                      >
                                        <option value="">Select…</option>
                                        {sr.options.map((so) => (
                                          <option key={so.code} value={so.code}>
                                            {so.label}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        disabled={readOnly}
                                        className="input h-7 text-sm"
                                        value={picked.values[sr.key]?.text ?? ''}
                                        onChange={(e) =>
                                          setComponentValue(o.code, sr.key, { text: e.target.value })
                                        }
                                      />
                                    )}
                                  </label>
                                );
                              })}
                            </div>
                          )}
                          {o.note && (
                            <p className="mt-1 text-[11px] text-surface-500">{o.note}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );

            if (row.kind === 'field')
              return (
                <label key={row.id} className="mb-2 block">
                  <span className="mb-0.5 block text-xs text-surface-600">{row.label}</span>
                  {row.control === 'boolean' ? (
                    <select
                      disabled={readOnly}
                      className="input h-8 text-sm"
                      value={value.values[row.key]?.text ?? ''}
                      onChange={(e) => setValue(row.key, { text: e.target.value })}
                    >
                      <option value="">—</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                  ) : (
                    <input
                      disabled={readOnly}
                      className="input h-8 text-sm"
                      value={value.values[row.key]?.text ?? ''}
                      onChange={(e) => setValue(row.key, { text: e.target.value })}
                    />
                  )}
                </label>
              );

            const selected = row.options.find(
              (o) => o.code === value.values[row.key]?.optionCode
            );
            const pinned = row.key === pinnedKey;
            return (
              <div key={row.id} className="mb-2">
                <label className="block">
                  <span className="mb-0.5 flex items-center gap-1 text-xs text-surface-600">
                    {row.label}
                    {pinned && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-surface-400">
                        <Lock className="h-3 w-3" />
                        set by {item?.code}
                      </span>
                    )}
                  </span>
                  <select
                    disabled={readOnly || pinned}
                    className="input h-8 text-sm"
                    value={value.values[row.key]?.optionCode ?? ''}
                    onChange={(e) => setValue(row.key, { optionCode: e.target.value, text: '' })}
                  >
                    <option value="">Select…</option>
                    {row.options.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.code} — {o.label}
                        {o.priceAdjust ? ` (${formatPriceAdjust(o.priceAdjust)})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {pinned && (
                  <p className="mt-1 text-[11px] text-surface-500">
                    {group.variantAxis.label} is fixed by the item code. Pick a different
                    code in this family to change it.
                  </p>
                )}
                {selected?.requiresText && (
                  <input
                    disabled={readOnly}
                    placeholder="Specify…"
                    className="input mt-1 h-8 text-sm"
                    value={value.values[row.key]?.text ?? ''}
                    onChange={(e) => setValue(row.key, { text: e.target.value })}
                  />
                )}
                {selected?.note && (
                  <p className="mt-1 text-[11px] text-surface-500">{selected.note}</p>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
