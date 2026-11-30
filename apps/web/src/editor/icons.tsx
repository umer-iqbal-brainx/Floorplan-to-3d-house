/** Small line icons for the editor toolbar (24 px grid, 1.75 stroke, drawn for this editor). */
import type { ReactNode } from 'react';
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
  stairPoly: (
    <Svg>
      <path d="M5 4h10l4 6-4 10H5z" />
      <path d="M5 9h12M5 14h12" />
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
