import { useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Plus,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { classNames, downloadCSV } from '@/lib/format';
import {
  applyMapping,
  autoMapColumns,
  blankRow,
  isBlankRow,
  looksLikeHeader,
  parseClipboardTable,
  positionalMapping,
  templateRows,
  type BulkColumn,
  type BulkReport,
  type BulkRow,
  type BulkSummary,
} from '@/lib/bulkPaste';

/**
 * Paste a block of Excel, see what it would do, fix what is wrong, import it.
 *
 * The order matters. A bulk loader that validates only on submit tells you
 * "12 rows failed" and leaves you to find them in a spreadsheet; this one
 * validates on every keystroke and marks the offending CELL, so the correction
 * happens where the mistake is visible. Nothing is written until the last
 * button, and the rows that could not be written are named afterwards rather
 * than counted.
 *
 * The component knows how to parse, map and edit a grid. It does not know what
 * any of it means — `validate` and `onImport` come from the master being
 * loaded, because only that master knows which codes may not collide.
 */
export function BulkPasteModal({
  open,
  onClose,
  title,
  subtitle,
  columns,
  validate,
  onImport,
  templateName,
  instructions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  columns: BulkColumn[];
  /** Called with every row, so duplicates ACROSS the paste can be caught. */
  validate: (rows: BulkRow[]) => BulkReport[];
  onImport: (rows: BulkRow[], reports: BulkReport[]) => BulkSummary;
  templateName: string;
  instructions?: ReactNode;
}) {
  const [raw, setRaw] = useState<string[][]>([]);
  const [sourceHeader, setSourceHeader] = useState<string[]>([]);
  const [mapping, setMapping] = useState<(string | null)[]>([]);
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [pasteOpen, setPasteOpen] = useState(true);
  const [summary, setSummary] = useState<BulkSummary | null>(null);
  const nextId = useRef(0);

  const reports = useMemo(
    () => (rows.length ? validate(rows) : []),
    // `validate` is rebuilt whenever the master data behind it changes, which
    // is exactly when the verdicts need recomputing.
    [rows, validate]
  );

  const counts = useMemo(() => {
    let create = 0;
    let update = 0;
    let skip = 0;
    let error = 0;
    let warned = 0;
    for (const r of reports) {
      if (r.action === 'error') error += 1;
      else if (r.action === 'create') create += 1;
      else if (r.action === 'update') update += 1;
      else skip += 1;
      if (Object.keys(r.warnings).length) warned += 1;
    }
    return { create, update, skip, error, warned, importable: create + update + skip };
  }, [reports]);

  const reset = () => {
    setRaw([]);
    setSourceHeader([]);
    setMapping([]);
    setRows([]);
    setPasteText('');
    setPasteOpen(true);
    setSummary(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const load = (text: string, mode: 'replace' | 'append') => {
    const table = parseClipboardTable(text);
    if (!table.length) return;

    const hasHeader = looksLikeHeader(table[0], columns);
    const body = hasHeader ? table.slice(1) : table;
    if (!body.length) return;

    const width = Math.max(...body.map((r) => r.length), hasHeader ? table[0].length : 0);
    const header = hasHeader
      ? Array.from({ length: width }, (_, i) => table[0][i] ?? '')
      : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    const map = hasHeader
      ? autoMapColumns(header, columns)
      : positionalMapping(width, columns);

    if (mode === 'append' && rows.length) {
      // A second paste keeps the mapping already agreed; only its own header
      // row, if it brought one, is dropped.
      const added = applyMapping(body, mapping.length ? mapping : map, columns, `p${nextId.current}`);
      nextId.current += 1;
      setRaw((prev) => [...prev, ...body]);
      setRows((prev) => [...prev, ...added.filter((r) => !isBlankRow(r))]);
    } else {
      setRaw(body);
      setSourceHeader(header);
      setMapping(map);
      setRows(applyMapping(body, map, columns, `p${nextId.current}`).filter((r) => !isBlankRow(r)));
      nextId.current += 1;
    }
    setPasteText('');
    setPasteOpen(false);
    setSummary(null);
  };

  /** Re-reading the paste is the only honest response to a mapping change. */
  const remap = (sourceIndex: number, key: string | null) => {
    const next = mapping.map((m, i) => {
      if (i === sourceIndex) return key;
      // One system field can only come from one column.
      return key && m === key ? null : m;
    });
    setMapping(next);
    setRows(applyMapping(raw, next, columns, `p${nextId.current}`).filter((r) => !isBlankRow(r)));
    nextId.current += 1;
  };

  const setCell = (rowId: string, key: string, value: string) =>
    setRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [key]: value } } : r))
    );

  const removeRow = (rowId: string) => setRows((prev) => prev.filter((r) => r.id !== rowId));

  const addRow = () => {
    nextId.current += 1;
    setRows((prev) => [...prev, blankRow(columns, `new-${nextId.current}`)]);
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text.trim()) return;
    e.preventDefault();
    load(text, rows.length ? 'append' : 'replace');
  };

  const downloadTemplate = () => downloadCSV(templateName, templateRows(columns));

  const runImport = () => {
    const keep: BulkRow[] = [];
    const keepReports: BulkReport[] = [];
    rows.forEach((r, i) => {
      if (reports[i]?.action !== 'error') {
        keep.push(r);
        keepReports.push(reports[i]);
      }
    });
    const result = onImport(keep, keepReports);
    // Rows the grid rejected are failures of the import as a whole, whatever
    // the importer counted among the rows it was handed.
    const rejected = rows
      .map((_, i) => i)
      .filter((i) => reports[i]?.action === 'error')
      .map((i) => ({
        line: i + 1,
        reason: Object.values(reports[i].errors)[0] ?? 'Row could not be validated.',
      }));
    setSummary({
      ...result,
      failed: result.failed + rejected.length,
      failures: [...rejected, ...result.failures].sort((a, b) => a.line - b.line),
    });
  };

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      subtitle={subtitle}
      size="full"
      fitViewport
      footer={
        summary ? (
          <>
            <Button variant="secondary" onClick={reset}>
              Paste another sheet
            </Button>
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={downloadTemplate}
            >
              Download Template
            </Button>
            <Button variant="primary" onClick={runImport} disabled={counts.importable === 0}>
              Validate &amp; Import
              {counts.importable > 0 && ` ${counts.importable} ${counts.importable === 1 ? 'row' : 'rows'}`}
            </Button>
          </>
        )
      }
    >
      {summary ? (
        <ImportSummary summary={summary} />
      ) : (
        <div className="space-y-3">
          {instructions && (
            <div className="rounded-xl border border-surface-200 bg-surface-50 px-3 py-2 text-[12px] leading-5 text-surface-600">
              {instructions}
            </div>
          )}

          {pasteOpen || rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-3">
              <label className="label flex items-center gap-1.5">
                <ClipboardPaste className="h-3.5 w-3.5 text-brand-600" />
                Paste your Excel rows here
              </label>
              <textarea
                autoFocus
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                onPaste={onPaste}
                placeholder={`Select the rows in Excel, copy, and press Ctrl+V (⌘V) in this box.\n\nThe first row may be your sheet's own header — it will be matched to the fields below automatically.`}
                className="input h-28 resize-y font-mono text-[11px] leading-5"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!pasteText.trim()}
                  onClick={() => load(pasteText, rows.length ? 'append' : 'replace')}
                >
                  {rows.length ? 'Append rows' : 'Load rows'}
                </Button>
                {rows.length > 0 && (
                  <>
                    <Button size="sm" variant="ghost" disabled={!pasteText.trim()} onClick={() => load(pasteText, 'replace')}>
                      Replace all rows
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPasteOpen(false)}>
                      Back to the grid
                    </Button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <StatChip tone="brand" label={`${rows.length} ${rows.length === 1 ? 'row' : 'rows'} loaded`} />
              {counts.create > 0 && <StatChip tone="green" label={`${counts.create} new`} />}
              {counts.update > 0 && <StatChip tone="sky" label={`${counts.update} update`} />}
              {counts.skip > 0 && <StatChip tone="gray" label={`${counts.skip} unchanged`} />}
              {counts.warned > 0 && <StatChip tone="amber" label={`${counts.warned} with warnings`} />}
              {counts.error > 0 && <StatChip tone="rose" label={`${counts.error} to fix`} />}
              <div className="ml-auto flex items-center gap-1.5">
                <Button size="sm" variant="secondary" leftIcon={<ClipboardPaste className="h-3.5 w-3.5" />} onClick={() => setPasteOpen(true)}>
                  Paste more
                </Button>
                <Button size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={addRow}>
                  Add row
                </Button>
                <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={reset}>
                  Clear
                </Button>
              </div>
            </div>
          )}

          {rows.length > 0 && sourceHeader.length > 0 && (
            <ColumnMapping
              sourceHeader={sourceHeader}
              mapping={mapping}
              columns={columns}
              onChange={remap}
            />
          )}

          {rows.length > 0 && (
            <BulkGrid
              columns={columns}
              rows={rows}
              reports={reports}
              onCell={setCell}
              onRemove={removeRow}
            />
          )}
        </div>
      )}
    </Modal>
  );
}

/**
 * Which pasted column feeds which field. Shown even when every column was
 * recognised: a mapping the user cannot see is a mapping they cannot correct,
 * and a sheet whose 'Code' column means something else entirely is exactly the
 * paste that needs catching before it is imported.
 */
function ColumnMapping({
  sourceHeader,
  mapping,
  columns,
  onChange,
}: {
  sourceHeader: string[];
  mapping: (string | null)[];
  columns: BulkColumn[];
  onChange: (sourceIndex: number, key: string | null) => void;
}) {
  const missing = columns.filter((c) => c.required && !mapping.includes(c.key));
  return (
    <div className="rounded-xl border border-surface-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-100 bg-surface-50 px-3 py-2">
        <p className="text-[12px] font-semibold text-surface-700">Column mapping</p>
        {missing.length > 0 ? (
          <p className="text-[11px] font-medium text-amber-700">
            Not mapped: {missing.map((c) => c.label).join(', ')} — set them per row in the grid, or
            point a column at them here.
          </p>
        ) : (
          <p className="text-[11px] text-surface-500">Every required field has a column.</p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {sourceHeader.map((h, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span
              className="min-w-0 flex-1 truncate rounded-lg bg-surface-100 px-2 py-1 text-[11px] text-surface-600"
              title={h}
            >
              {h || `Column ${i + 1}`}
            </span>
            <ArrowRight className="h-3.5 w-3.5 flex-none text-surface-400" />
            <select
              className={classNames(
                'input h-8 min-w-0 flex-1 text-[11px]',
                !mapping[i] && 'text-surface-400'
              )}
              value={mapping[i] ?? ''}
              onChange={(e) => onChange(i, e.target.value || null)}
              aria-label={`Map column ${i + 1}`}
            >
              <option value="">Ignore this column</option>
              {columns.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                  {c.required ? ' *' : ''}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The editable preview. Every cell stays editable, valid or not. */
function BulkGrid({
  columns,
  rows,
  reports,
  onCell,
  onRemove,
}: {
  columns: BulkColumn[];
  rows: BulkRow[];
  reports: BulkReport[];
  onCell: (rowId: string, key: string, value: string) => void;
  onRemove: (rowId: string) => void;
}) {
  return (
    <div className="max-h-[52vh] overflow-auto rounded-xl border border-surface-200">
      <table className="w-full border-collapse text-[11px]">
        <thead className="sticky top-0 z-10 bg-surface-50">
          <tr>
            <th className="w-10 border-b border-surface-200 px-2 py-1.5 text-left font-semibold text-surface-500">
              #
            </th>
            <th className="w-24 border-b border-surface-200 px-2 py-1.5 text-left font-semibold text-surface-500">
              Status
            </th>
            {columns.map((c) => (
              <th
                key={c.key}
                style={{ minWidth: c.width ?? '130px' }}
                className="border-b border-l border-surface-200 px-2 py-1.5 text-left font-semibold text-surface-600"
                title={c.hint}
              >
                {c.label}
                {c.required && <span className="text-rose-500"> *</span>}
              </th>
            ))}
            <th className="w-64 border-b border-l border-surface-200 px-2 py-1.5 text-left font-semibold text-surface-500">
              Issue
            </th>
            <th className="w-9 border-b border-l border-surface-200" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const rep = reports[i] ?? { action: 'skip' as const, errors: {}, warnings: {} };
            const issue =
              Object.values(rep.errors)[0] ?? Object.values(rep.warnings)[0] ?? rep.note ?? '';
            return (
              <tr
                key={row.id}
                className={classNames(
                  'align-top',
                  rep.action === 'error'
                    ? 'bg-rose-50/50'
                    : Object.keys(rep.warnings).length
                      ? 'bg-amber-50/40'
                      : 'odd:bg-surface-50/40'
                )}
              >
                <td className="px-2 py-1 tabular-nums text-surface-400">{i + 1}</td>
                <td className="px-2 py-1">
                  <ActionChip action={rep.action} />
                </td>
                {columns.map((c) => {
                  const err = rep.errors[c.key];
                  const warn = rep.warnings[c.key];
                  const value = row.cells[c.key] ?? '';
                  const tone = err
                    ? 'border-rose-400 bg-rose-50 text-rose-900'
                    : warn
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : '';
                  return (
                    <td key={c.key} className="border-l border-surface-100 px-1 py-1">
                      {c.options ? (
                        <select
                          value={value}
                          title={err ?? warn ?? c.hint}
                          onChange={(e) => onCell(row.id, c.key, e.target.value)}
                          aria-label={c.label}
                          className={classNames('input h-7 px-1 text-[11px]', tone)}
                        >
                          <option value="">—</option>
                          {c.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                          {/* A pasted value the list does not hold is kept
                              visible: blanking it would hide the mistake. */}
                          {value && !c.options.some((o) => o.value === value) && (
                            <option value={value}>{value}</option>
                          )}
                        </select>
                      ) : (
                        <input
                          value={value}
                          title={err ?? warn ?? c.hint}
                          onChange={(e) => onCell(row.id, c.key, e.target.value)}
                          aria-label={c.label}
                          className={classNames('input h-7 px-1.5 text-[11px]', tone)}
                        />
                      )}
                    </td>
                  );
                })}
                <td className="border-l border-surface-100 px-2 py-1.5">
                  <span
                    className={classNames(
                      'block truncate',
                      Object.keys(rep.errors).length
                        ? 'font-medium text-rose-700'
                        : Object.keys(rep.warnings).length
                          ? 'text-amber-700'
                          : 'text-surface-500'
                    )}
                    title={issue}
                  >
                    {issue || '—'}
                  </span>
                </td>
                <td className="border-l border-surface-100 px-1 py-1 text-center">
                  <button
                    type="button"
                    onClick={() => onRemove(row.id)}
                    title="Remove this row from the import"
                    className="rounded p-1 text-surface-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ActionChip({ action }: { action: BulkReport['action'] }) {
  const meta = {
    create: { label: 'New', cls: 'bg-emerald-100 text-emerald-700' },
    update: { label: 'Update', cls: 'bg-sky-100 text-sky-700' },
    skip: { label: 'No change', cls: 'bg-surface-200 text-surface-600' },
    error: { label: 'Fix', cls: 'bg-rose-100 text-rose-700' },
  }[action];
  return (
    <span className={classNames('rounded px-1.5 py-0.5 text-[10px] font-semibold', meta.cls)}>
      {meta.label}
    </span>
  );
}

function StatChip({
  tone,
  label,
}: {
  tone: 'brand' | 'green' | 'sky' | 'amber' | 'rose' | 'gray';
  label: string;
}) {
  const cls = {
    brand: 'bg-brand-50 text-brand-700 border-brand-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    sky: 'bg-sky-50 text-sky-700 border-sky-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    rose: 'bg-rose-50 text-rose-700 border-rose-200',
    gray: 'bg-surface-50 text-surface-600 border-surface-200',
  }[tone];
  return (
    <span className={classNames('rounded-lg border px-2 py-1 text-[11px] font-semibold', cls)}>
      {label}
    </span>
  );
}

/** What the import actually did — counted, and then named where it failed. */
function ImportSummary({ summary }: { summary: BulkSummary }) {
  const tiles = [
    { label: 'Created', value: summary.created, cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
    { label: 'Updated', value: summary.updated, cls: 'border-sky-200 bg-sky-50 text-sky-700' },
    { label: 'Skipped', value: summary.skipped, cls: 'border-surface-200 bg-surface-50 text-surface-600' },
    { label: 'Failed', value: summary.failed, cls: 'border-rose-200 bg-rose-50 text-rose-700' },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        {summary.failed === 0 ? (
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        ) : (
          <AlertTriangle className="h-5 w-5 text-amber-600" />
        )}
        <p className="text-sm font-semibold text-surface-800">
          {summary.failed === 0
            ? 'Import complete.'
            : `Imported with ${summary.failed} ${summary.failed === 1 ? 'row' : 'rows'} left out.`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={classNames('rounded-xl border px-3 py-2.5', t.cls)}>
            <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{t.label}</p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums">{t.value}</p>
          </div>
        ))}
      </div>

      {summary.note && <p className="text-[12px] leading-5 text-surface-600">{summary.note}</p>}

      {summary.failures.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-rose-200">
          <p className="border-b border-rose-100 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-700">
            Rows not imported
          </p>
          <div className="max-h-56 overflow-y-auto">
            {summary.failures.map((f, i) => (
              <p
                key={`${f.line}-${i}`}
                className="flex items-start gap-2 border-b border-surface-100 px-3 py-1.5 text-[11px] leading-4 last:border-b-0"
              >
                <XCircle className="mt-px h-3.5 w-3.5 flex-none text-rose-500" />
                <span>
                  <span className="font-semibold text-surface-700">Row {f.line}</span> — {f.reason}
                </span>
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
