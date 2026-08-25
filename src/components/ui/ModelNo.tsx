import { classNames } from '@/lib/format';

/**
 * A decodification number with the segments that vary across its family picked
 * out. Every finished good in a family shares most of its number; reading which
 * part a variant actually changes should not mean diffing two twenty-segment
 * strings by eye.
 */
export function ModelNo({
  value,
  varying,
  className,
}: {
  value: string;
  /** Segment indexes that differ across the family, from varyingSegments(). */
  varying?: Set<number>;
  className?: string;
}) {
  const parts = value.split('-');
  return (
    // Table cells are nowrap, and these run past sixty characters. Wrapping is
    // allowed at the segment separators, which are natural break points anyway.
    <span
      title={value}
      className={classNames(
        'block whitespace-normal break-words font-mono text-[11px] leading-snug',
        className
      )}
    >
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && <span className="text-surface-300">-</span>}
          <span
            className={
              varying?.has(i)
                ? 'rounded-sm bg-brand-50 px-0.5 font-semibold text-brand-700'
                : 'text-surface-500'
            }
          >
            {p}
          </span>
        </span>
      ))}
    </span>
  );
}
