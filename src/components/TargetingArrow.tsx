import React from 'react';

interface TargetingArrowProps {
  from: { x: number; y: number } | null;
  to: { x: number; y: number } | null;
  color?: string;
}

export const TargetingArrow: React.FC<TargetingArrowProps> = ({
  from,
  to,
  color = '#F59E0B',
}) => {
  if (!from || !to) return null;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 16) return null;

  // Lift control point vertically for a clean MTG Arena arc
  const cx = (from.x + to.x) / 2;
  const cy = Math.min(from.y, to.y) - Math.min(130, dist * 0.25);

  const angle = Math.atan2(to.y - cy, to.x - cx);
  const headLen = 16;
  const p1x = to.x - headLen * Math.cos(angle - Math.PI / 6);
  const p1y = to.y - headLen * Math.sin(angle - Math.PI / 6);
  const p2x = to.x - headLen * Math.cos(angle + Math.PI / 6);
  const p2y = to.y - headLen * Math.sin(angle + Math.PI / 6);

  return (
    <svg
      className="fixed inset-0 z-50 pointer-events-none"
      width="100%"
      height="100%"
    >
      <defs>
        <filter id="arrow-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <path
        d={`M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`}
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeDasharray="10 6"
        strokeLinecap="round"
        filter="url(#arrow-glow)"
      />
      <polygon
        points={`${to.x},${to.y} ${p1x},${p1y} ${p2x},${p2y}`}
        fill={color}
        filter="url(#arrow-glow)"
      />
      <circle cx={from.x} cy={from.y} r="5" fill={color} />
    </svg>
  );
};
