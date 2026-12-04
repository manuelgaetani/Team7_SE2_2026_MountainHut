import { groupColor } from '../lib/floorPalette.ts';

interface GroupBadgeProps {
  // The group: it picks the colour.
  label: string;
  // What the badge shows, the initial of who booked; the label when not given.
  mark?: string;
  className?: string;
}

// The mark of a group on its colour: the mark is what identifies the group, the colour only
// reinforces it.
export function GroupBadge({ label, mark = label, className = '' }: GroupBadgeProps) {
  const { background, color } = groupColor(label);
  return (
    <span
      className={`group-badge ${className}`.trim()}
      style={{ backgroundColor: background, color }}
      aria-hidden="true"
    >
      {mark}
    </span>
  );
}
