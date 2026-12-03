/**
 * International Symbol of Access, simplified, drawn in a 24 × 24 box. A vector icon rather
 * than the ♿ emoji, which browsers draw as a coloured picture that ignores our palette.
 */
export const WHEELCHAIR_PATHS = {
  head: { cx: 12.5, cy: 4.5, r: 2 },
  body: 'M12 8v6h5l2.5 5',
  wheel: 'M9.2 11.2a5.3 5.3 0 1 0 6.6 6.8',
};

export function WheelchairMark({ color, transform }: { color: string; transform?: string }) {
  return (
    <g transform={transform} aria-hidden="true">
      <circle {...WHEELCHAIR_PATHS.head} fill={color} />
      <path
        d={WHEELCHAIR_PATHS.body}
        fill="none"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={WHEELCHAIR_PATHS.wheel}
        fill="none"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
    </g>
  );
}
