import type { PlanDoc } from '@floorplan/plan-schema';
import { useEffect, useRef, useState } from 'react';
import { Layer, Line, Rect, Stage } from 'react-konva';
import { CANVAS_COLORS } from './canvasColors';
import { planBounds } from '@floorplan/geometry';

const PADDING_PX = 24;

/** Placeholder 2D view: draws the walls with react-konva. Plan y is up, screen y is down. */
export function PlanCanvas2D({ plan }: { plan: PlanDoc }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const b = planBounds(plan);
  const scale = Math.max(
    0,
    Math.min(
      (size.width - PADDING_PX * 2) / (b.maxX - b.minX),
      (size.height - PADDING_PX * 2) / (b.maxY - b.minY),
    ),
  );
  const toScreen = (p: { x: number; y: number }) => [
    PADDING_PX + (p.x - b.minX) * scale,
    PADDING_PX + (b.maxY - p.y) * scale,
  ];

  return (
    <div ref={box} className="canvas-box">
      <Stage width={size.width} height={size.height}>
        <Layer>
          <Rect width={size.width} height={size.height} fill={CANVAS_COLORS.paper} />
          {plan.walls.map((w) => (
            <Line
              key={w.id}
              points={[...toScreen(w.a), ...toScreen(w.b)]}
              stroke={w.exterior ? CANVAS_COLORS.wallExterior2d : CANVAS_COLORS.wallInterior2d}
              strokeWidth={Math.max(1, w.thicknessM * scale)}
              lineCap="square"
            />
          ))}
        </Layer>
      </Stage>
    </div>
  );
}
