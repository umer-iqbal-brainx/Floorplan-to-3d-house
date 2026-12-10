/** Small line icons for the editor toolbar (24 px grid, 1.75 stroke, drawn for this editor). */
import type { ReactNode } from 'react';
import type { DeviceKind } from '@floorplan/plan-schema';
import type { Tool } from './model';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      className="pe-icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function ToolIcon({ tool }: { tool: Tool }) {
  return <>{TOOL_ICONS[tool]}</>;
}

const TOOL_ICONS: Record<Tool, ReactNode> = {
  select: (
    <Svg>
      <path d="M5 3l14 8-6 1.5L10 19z" />
    </Svg>
  ),
  wall: (
    <Svg>
      <path d="M3 17V7h8v10M11 12h10" />
      <circle cx="3" cy="17" r="1" fill="currentColor" />
      <circle cx="21" cy="12" r="1" fill="currentColor" />
    </Svg>
  ),
  door: (
    <Svg>
      <path d="M3 20h4M17 20h4M7 20V6" />
      <path d="M7 6a14 14 0 0 1 10 14" strokeDasharray="2 2.5" />
    </Svg>
  ),
  window: (
    <Svg>
      <path d="M3 12h3M18 12h3" />
      <rect x="6" y="9" width="12" height="6" rx="0.5" />
      <path d="M6 12h12" />
    </Svg>
  ),
  stair: (
    <Svg>
      <rect x="6" y="3" width="12" height="18" rx="0.5" />
      <path d="M6 7.5h12M6 12h12M6 16.5h12" />
    </Svg>
  ),
  area: (
    <Svg>
      <path d="M4 6l8-3 8 4-2 12H6z" strokeDasharray="2.5 2" />
      <path d="M9 15c1-3 2-4 3-6 1 2 2 3 3 6" />
    </Svg>
  ),
  stairPoly: (
    <Svg>
      <path d="M5 4h10l4 6-4 10H5z" />
      <path d="M5 9h12M5 14h12" />
    </Svg>
  ),
  device: (
    <Svg>
      <circle cx="12" cy="11" r="4" />
      <path d="M12 3v2M5.5 5.5l1.4 1.4M18.5 5.5l-1.4 1.4M4 11h2M18 11h2M10 18h4M10.5 21h3" />
    </Svg>
  ),
  scale: (
    <Svg>
      <rect x="2" y="8" width="20" height="8" rx="1" />
      <path d="M6 8v3M10 8v4M14 8v3M18 8v4" />
    </Svg>
  ),
  align: (
    <Svg>
      <rect x="3" y="3" width="12" height="12" rx="0.5" strokeDasharray="2 2" />
      <rect x="9" y="9" width="12" height="12" rx="0.5" />
    </Svg>
  ),
};

export const UndoIcon = () => (
  <Svg>
    <path d="M9 7L4 12l5 5" />
    <path d="M4 12h11a5 5 0 0 1 0 10h-2" />
  </Svg>
);

export const RedoIcon = () => (
  <Svg>
    <path d="M15 7l5 5-5 5" />
    <path d="M20 12H9a5 5 0 0 0 0 10h2" />
  </Svg>
);

export const FitIcon = () => (
  <Svg>
    <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
  </Svg>
);

/** Device kinds; the plan markers echo these shapes (rays, blades, wide box, screen, plate...). */
export function DeviceKindIcon({ kind }: { kind: DeviceKind }) {
  return <>{DEVICE_ICONS[kind]}</>;
}

const DEVICE_ICONS: Record<DeviceKind, ReactNode> = {
  light: (
    <Svg>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
    </Svg>
  ),
  fan: (
    <Svg>
      <circle cx="12" cy="12" r="2" />
      <path d="M12 10c-1-3 0-6 3-6.5 1.5 1.5 0 5-3 6.5zM14 12c3-1 6 0 6.5 3-1.5 1.5-5 0-6.5-3zM12 14c1 3 0 6-3 6.5-1.5-1.5 0-5 3-6.5zM10 12c-3 1-6 0-6.5-3 1.5-1.5 5 0 6.5 3z" />
    </Svg>
  ),
  ac: (
    <Svg>
      <rect x="3" y="5" width="18" height="8" rx="1.5" />
      <path d="M6 10h12M8 16.5c0 1.5-1 2-1 3.5M12 16.5c0 1.5-1 2-1 3.5M16 16.5c0 1.5-1 2-1 3.5" />
    </Svg>
  ),
  tv: (
    <Svg>
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M9 20h6M12 16v4" />
    </Svg>
  ),
  switch: (
    <Svg>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <rect x="10" y="7" width="4" height="6" rx="1" />
    </Svg>
  ),
  door: (
    <Svg>
      <path d="M3 20h4M17 20h4M7 20V6" />
      <path d="M7 6a14 14 0 0 1 10 14" strokeDasharray="2 2.5" />
      <circle cx="16" cy="8" r="2.5" />
    </Svg>
  ),
  cover: (
    <Svg>
      <rect x="5" y="4" width="14" height="16" rx="0.5" />
      <path d="M5 8h14M5 12h14M12 16v2" />
    </Svg>
  ),
  sensor: (
    <Svg>
      <path d="M12 3l9 9-9 9-9-9z" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </Svg>
  ),
};
