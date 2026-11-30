// Dev-only harness for the viewer: `pnpm --filter @floorplan/web dev`, then open
// /src/viewer/demo/index.html. Not part of the production build.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles.css';
import { Demo } from './Demo';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
