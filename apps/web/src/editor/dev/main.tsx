/**
 * Dev-only sandbox for the plan editor: open /src/editor/dev/index.html on the Vite dev server.
 * Not part of the production build (only apps/web/index.html is an entry).
 * The app font (Archivo) is loaded by apps/web/src/main.tsx, not here, so the sandbox uses the
 * system-ui fallback.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles.css';
import { SandboxApp } from './SandboxApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SandboxApp />
  </StrictMode>,
);
