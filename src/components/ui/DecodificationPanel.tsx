import type {
  DecodificationMaster,
  ItemGroup,
  LineDecodification,
  SpecValue,
} from '@/types';
import { initLineDecodification, isStale, recompose } from '@/lib/decodification';
import { classNames } from '@/lib/format';
import { Button } from './Button';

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
}: {
  group: ItemGroup;
  master: DecodificationMaster;
  value: LineDecodification;
  onChange: (next: LineDecodification) => void;
  readOnly?: boolean;
}) {
  const setValue = (key: string, patch: SpecValue) =>
    onChange(
      recompose(group, master, {
        ...value,
        values: { ...value.values, [key]: { ...value.values[key], ...patch } },
      })
    );

  const toggleAddOn = (code: string) =>
    onChange(
      recompose(group, master, {
        ...value,
        addOns: value.addOns.includes(code)
          ? value.addOns.filter((c) => c !== code)
          : [...value.addOns, code],
      })
    );

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-surface-50 px-3 py-2">
        <span className="text-[11px] uppercase tracking-wide text-surface-500">
          Decodification No.
        </span>
        <div className="break-all font-mono text-sm text-surface-800">
          {value.composedModelNo}
        </div>
      </div>

      {isStale(value, master) && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
          <span className="text-amber-800">
            Master updated to v{master.version}; this line uses v{value.masterVersion}.
          </span>
          {!readOnly && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onChange(initLineDecodification(group, master))}
            >
              Refresh from master
            </Button>
          )}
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

            if (row.kind === 'addons')
              return (
                <div key={row.id} className="mb-2">
                  <div className="mb-1 text-xs text-surface-600">{row.label}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {row.options.map((o) => (
                      <button
                        key={o.code}
                        type="button"
                        disabled={readOnly}
                        onClick={() => toggleAddOn(o.code)}
                        className={classNames(
                          'chip',
                          value.addOns.includes(o.code) && 'bg-brand-100 text-brand-800 ring-1 ring-brand-300',
                          !readOnly && 'cursor-pointer'
                        )}
                      >
                        {o.label}
                      </button>
                    ))}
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
            return (
              <div key={row.id} className="mb-2">
                <label className="block">
                  <span className="mb-0.5 block text-xs text-surface-600">{row.label}</span>
                  <select
                    disabled={readOnly}
                    className="input h-8 text-sm"
                    value={value.values[row.key]?.optionCode ?? ''}
                    onChange={(e) => setValue(row.key, { optionCode: e.target.value, text: '' })}
                  >
                    <option value="">Select…</option>
                    {row.options.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.code} — {o.label}
                      </option>
                    ))}
                  </select>
                </label>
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
