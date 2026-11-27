import type { PlanDoc } from '@floorplan/plan-schema';
import { Grid, OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { CANVAS_COLORS } from './canvasColors';
import { planBounds } from '@floorplan/geometry';

const WALL_HEIGHT_M = 2.8;

/**
 * Placeholder 3D view: one box per wall. The real scene builder lives in packages/geometry (M1).
 * Three.js is Y-up, so plan (x, y) maps to world (x, -z).
 */
export function HouseCanvas3D({ plan }: { plan: PlanDoc }) {
  const b = planBounds(plan);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;

  return (
    <div className="canvas-box">
      <Canvas camera={{ position: [10, 9, 10], fov: 45 }}>
        <color attach="background" args={[CANVAS_COLORS.background3d]} />
        <ambientLight intensity={0.6} />
        <directionalLight position={[8, 12, 6]} intensity={1.2} />
        <group position={[-cx, 0, cy]}>
          {plan.walls.map((w) => {
            const dx = w.b.x - w.a.x;
            const dy = w.b.y - w.a.y;
            const length = Math.hypot(dx, dy) + w.thicknessM;
            return (
              <mesh
                key={w.id}
                position={[(w.a.x + w.b.x) / 2, WALL_HEIGHT_M / 2, -(w.a.y + w.b.y) / 2]}
                rotation={[0, Math.atan2(dy, dx), 0]}
              >
                <boxGeometry args={[length, WALL_HEIGHT_M, w.thicknessM]} />
                <meshStandardMaterial
                  color={w.exterior ? CANVAS_COLORS.wallExterior3d : CANVAS_COLORS.wallInterior3d}
                />
              </mesh>
            );
          })}
        </group>
        <Grid args={[40, 40]} cellSize={1} sectionSize={5} fadeDistance={40} />
        <OrbitControls makeDefault />
      </Canvas>
    </div>
  );
}
