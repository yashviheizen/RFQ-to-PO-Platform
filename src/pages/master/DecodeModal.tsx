import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Droplet, Search, ShieldOff } from 'lucide-react';
import { Button, Modal, StatusBadge } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { decodeModelNo, suitabilityFlags, TRAIT_LABEL } from '@/lib/decoder';
import type { MaterialTrait } from '@/types';
import { classNames } from '@/lib/format';

const TRAIT_TONE: Record<MaterialTrait, string> = {
  corrosion_prone: 'border-rose-200 bg-rose-50 text-rose-700',
  chloride_sensitive: 'border-amber-200 bg-amber-50 text-amber-700',
  temperature_limited: 'border-amber-200 bg-amber-50 text-amber-700',
  brittle: 'border-amber-200 bg-amber-50 text-amber-700',
  corrosion_resistant: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  chemically_inert: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

function TraitChip({ trait }: { trait: MaterialTrait }) {
  return (
    <span
      className={classNames(
        'rounded border px-1.5 py-0.5 text-[10px] font-medium',
        TRAIT_TONE[trait]
      )}
    >
      {TRAIT_LABEL[trait]}
    </span>
  );
}

/**
 * Read a decodification number back to the product it describes. The reverse
 * of what a quotation line composes: paste a number off a nameplate, an old
 * quotation or a customer's email and see what each segment means, which parts
 * touch the medium, and which materials carry a service risk.
 */
export function DecodeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { itemGroups, decodificationMasters, itemCodes } = useApp();
  const [input, setInput] = useState('');

  const result = useMemo(
    () => decodeModelNo(input, itemGroups, decodificationMasters, itemCodes),
    [input, itemGroups, decodificationMasters, itemCodes]
  );

  const flags = useMemo(() => {
    if (!result.master) return [];
    return suitabilityFlags(
      result.master,
      result.segments
        .filter((s) => s.kind === 'option' && s.rowKey)
        .map((s) => ({ rowKey: s.rowKey as string, optionCode: s.code }))
    );
  }, [result]);

  const example = itemGroups.find((g) => g.decodificationMasterId)?.modelPrefix ?? 'FMIPL-EMFM-';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Decode a model number"
      subtitle="Read a decodification number back to the product, its wetted parts and its material risks"
      size="xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-surface-400" />
          <input
            autoFocus
            className="input h-11 pl-9 font-mono text-sm"
            placeholder={`${example}TS1-F-C-F1`}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </div>

        {!input.trim() ? (
          <p className="rounded-lg bg-surface-50 px-3 py-6 text-center text-sm text-surface-500">
            Paste a decodification number to see what it decodes to.
          </p>
        ) : !result.group ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {result.reason}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-50 px-3 py-2 text-sm">
              <span className="font-medium text-surface-800">{result.group.name}</span>
              <span className="chip">{result.group.prefix}</span>
              {result.itemCode && (
                <>
                  <span className="text-surface-400">·</span>
                  <span className="text-surface-600">
                    {result.itemCode.code} — {result.itemCode.variantValue}
                  </span>
                </>
              )}
              <span className="ml-auto">
                {result.ok ? (
                  <StatusBadge tone="green" label="Fully decoded" />
                ) : (
                  <StatusBadge tone="amber" label="Partly decoded" />
                )}
              </span>
            </div>

            {flags.length > 0 && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Material risk on wetted parts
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

            <div className="overflow-hidden rounded-lg border border-surface-200">
              <table className="w-full text-sm">
                <thead className="bg-surface-50 text-[10px] uppercase tracking-wide text-surface-500">
                  <tr>
                    <th className="w-12 px-3 py-2 text-left">#</th>
                    <th className="w-24 px-3 py-2 text-left">Code</th>
                    <th className="px-3 py-2 text-left">Answers</th>
                    <th className="px-3 py-2 text-left">Means</th>
                    <th className="w-28 px-3 py-2 text-left">Contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100">
                  {result.segments.map((s) => (
                    <tr key={s.index} className={s.kind === 'unknown' ? 'bg-amber-50/60' : ''}>
                      <td className="px-3 py-1.5 text-surface-400">{s.index}</td>
                      <td className="px-3 py-1.5 font-mono text-[12px] font-medium text-surface-800">
                        {s.code}
                      </td>
                      <td className="px-3 py-1.5 text-surface-600">
                        {s.kind === 'unknown' ? (
                          <span className="text-amber-700">Not in this datasheet</span>
                        ) : (
                          <>
                            {s.rowLabel}
                            {s.kind === 'component' && (
                              <span className="ml-1.5 chip text-[10px]">supplied with</span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="text-surface-800">{s.optionLabel ?? '—'}</div>
                        {(s.traits?.length || s.note) && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            {s.traits?.map((t) => <TraitChip key={t} trait={t} />)}
                            {s.note && (
                              <span className="text-[10px] text-surface-400">{s.note}</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        {s.contact === 'wetted' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-blue-700">
                            <Droplet className="h-3 w-3" /> Wetted
                          </span>
                        ) : s.contact === 'non_wetted' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-surface-400">
                            <ShieldOff className="h-3 w-3" /> Non-wetted
                          </span>
                        ) : (
                          <span className="text-[11px] text-surface-300">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {result.missing.length > 0 && (
              <div className="rounded-lg border border-surface-200 px-3 py-2">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-surface-500">
                  Not stated in this number ({result.missing.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {result.missing.map((m) => (
                    <span key={m.key} className="chip text-[11px]">
                      {m.contact === 'wetted' && <Droplet className="h-3 w-3 text-blue-500" />}
                      {m.label}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {result.ok && !flags.length && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="h-4 w-4" />
                Every segment recognised, and no wetted material carries a flagged risk.
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
