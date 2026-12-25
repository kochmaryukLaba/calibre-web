import { useState } from 'react';
import { WATCH_ZONES } from '../../data/watchZones.ts';
import type { IntakeMark, WatchClassId, ZoneId } from '../../domain/types.ts';

const ZONE_LABELS: Record<ZoneId, string> = {
  crystal: '01 · SAPPHIRE CRYSTAL',
  bezel: '02 · BEZEL & CROWN',
  dial: '03 · DIAL & HANDS',
  movement: '04 · MECHANICAL MOVEMENT',
  case_bracelet: '05 · CASE & BRACELET',
};

// Render order so front-view nested layers (case -> bezel -> dial) stack properly
const RENDER_ORDER: ZoneId[] = [
  'case_bracelet',
  'bezel',
  'dial',
  'movement',
  'crystal',
];

interface WatchSchematic2DProps {
  watchClass: WatchClassId;
  selectedZones?: readonly ZoneId[];
  activeZone?: ZoneId | null;
  onToggleZone?: (zoneId: ZoneId) => void;
  onHoverZone?: (zoneId: ZoneId | null) => void;
  onPlaceMark?: (x: number, y: number) => void;
  marks?: readonly IntakeMark[];
  interactive?: boolean;
  borderless?: boolean;
  className?: string;
}

export function WatchSchematic2D({
  watchClass,
  selectedZones = [],
  activeZone = null,
  onToggleZone,
  onHoverZone,
  onPlaceMark,
  marks = [],
  interactive = true,
  borderless = false,
  className = '',
}: WatchSchematic2DProps) {
  const [hovered, setHovered] = useState<ZoneId | null>(null);
  const schematic = WATCH_ZONES.classes[watchClass];
  const selectedSet = new Set(selectedZones);

  const handleEnter = (zoneId: ZoneId) => {
    if (!interactive) return;
    setHovered(zoneId);
    onHoverZone?.(zoneId);
  };

  const handleLeave = () => {
    if (!interactive) return;
    setHovered(null);
    onHoverZone?.(null);
  };

  return (
    <div
      className={`relative w-full overflow-hidden rounded-[12px] ${
        borderless
          ? 'bg-transparent'
          : 'border border-white/[0.07] bg-bg/80'
      } ${className}`}
    >
      <svg
        viewBox={schematic.viewBox}
        className={`block h-full w-full select-none ${onPlaceMark ? 'cursor-crosshair' : ''}`}
        role="img"
        aria-label={`${watchClass} watch technical schematic with 5 selectable assemblies`}
        onClick={(e) => {
          if (!onPlaceMark) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return;
          const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
          onPlaceMark(nx, ny);
        }}
      >
        {/* Subtle technical grid */}
        <defs>
          <pattern
            id={`grid-${watchClass}`}
            width="40"
            height="40"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 40 0 L 0 0 L 0 40"
              fill="none"
              stroke="#282C34"
              strokeWidth="0.6"
              strokeOpacity="0.45"
            />
          </pattern>
        </defs>
        <rect width="800" height="500" fill={`url(#grid-${watchClass})`} />

        {/* Section headers */}
        <text
          x="215"
          y="26"
          textAnchor="middle"
          fill="#8E95A0"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
          letterSpacing="1.6"
        >
          FRONT ELEVATION
        </text>
        <text
          x="606"
          y="26"
          textAnchor="middle"
          fill="#8E95A0"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
          letterSpacing="1.6"
        >
          EXPLODED ASSEMBLY
        </text>

        {/* Construction guides */}
        <g stroke="#282C34" strokeWidth="1" strokeDasharray="4 4" fill="none">
          {schematic.guides.map((d, idx) => (
            <path key={idx} d={d} />
          ))}
        </g>

        {/* Interactive watch zones */}
        {RENDER_ORDER.map((zoneId) => {
          const shape = schematic.zones[zoneId];
          const isSelected = selectedSet.has(zoneId);
          const isHighlighted =
            hovered === zoneId || activeZone === zoneId || isSelected;

          const fill = isSelected
            ? 'rgba(212, 175, 106, 0.22)'
            : hovered === zoneId || activeZone === zoneId
              ? 'rgba(212, 175, 106, 0.12)'
              : 'rgba(27, 30, 36, 0.85)';

          const stroke = isSelected
            ? '#D4AF6A'
            : hovered === zoneId || activeZone === zoneId
              ? '#D4AF6A'
              : '#606875';

          const detailStroke = isHighlighted ? '#D4AF6A' : '#8E95A0';

          return (
            <g
              key={zoneId}
              role={interactive ? 'button' : undefined}
              tabIndex={interactive ? 0 : undefined}
              aria-pressed={interactive ? isSelected : undefined}
              aria-label={ZONE_LABELS[zoneId]}
              className={
                interactive
                  ? 'cursor-pointer transition-colors focus:outline-none'
                  : undefined
              }
              onMouseEnter={() => handleEnter(zoneId)}
              onMouseLeave={handleLeave}
              onClick={() => interactive && onToggleZone?.(zoneId)}
              onKeyDown={(e) => {
                if (!interactive) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleZone?.(zoneId);
                }
              }}
            >
              {shape.paths.map((d, idx) => (
                <path
                  key={idx}
                  d={d}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isSelected ? 2 : 1.35}
                  strokeLinejoin="round"
                />
              ))}

              {shape.details.map((d, idx) => (
                <path
                  key={`det-${idx}`}
                  d={d}
                  fill="none"
                  stroke={detailStroke}
                  strokeWidth={1.1}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={isHighlighted ? 0.95 : 0.7}
                />
              ))}

              {/* Ruby accent jewels inside movement */}
              {zoneId === 'movement' && (
                <g aria-hidden="true">
                  <circle cx="560" cy="320" r="3.2" fill="#9E1B32" />
                  <circle cx="612" cy="316" r="2.6" fill="#9E1B32" />
                  <circle cx="660" cy="322" r="2.6" fill="#9E1B32" />
                </g>
              )}

              {/* Zone label on exploded stack */}
              <text
                x={shape.labelAnchor.x}
                y={shape.labelAnchor.y}
                textAnchor="middle"
                fill={isHighlighted ? '#D4AF6A' : '#AEB5C2'}
                fontSize="10.5"
                fontFamily="JetBrains Mono, monospace"
                letterSpacing="1"
              >
                {ZONE_LABELS[zoneId]}
              </text>
            </g>
          );
        })}

        {/* Optional intake defect marks (used in Workshop drawer) */}
        {marks.map((mark, index) => {
          const mx = mark.x * 800;
          const my = mark.y * 500;
          return (
            <g key={mark.id} transform={`translate(${mx}, ${my})`}>
              <circle
                r="10"
                fill="#0B0C0E"
                stroke="#FF7A70"
                strokeWidth="2"
              />
              <text
                y="3.5"
                textAnchor="middle"
                fill="#F2F0EB"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                {index + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
