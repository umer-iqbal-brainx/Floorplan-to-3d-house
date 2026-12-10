import type { ProjectSummary } from '@floorplan/plan-schema';
import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api/client';
import { projectHref } from '../useHashRoute';

const updated = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Most slabs the section glyph draws; taller houses show this many. */
const GLYPH_MAX_FLOORS = 4;

/**
 * A tiny building section for a project: one slab per floor over a ground line, under a roof
 * line. Echoes the floor switcher in the workspace, so a row reads as the house it opens.
 */
function SectionGlyph({ floors }: { floors: number }) {
  const n = Math.max(1, Math.min(floors, GLYPH_MAX_FLOORS));
  const slab = 22 / n;
  return (
    <svg className="section-glyph" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
      <path className="section-glyph-roof" d="M8 12 20 5l12 7" />
      {Array.from({ length: n }, (_, i) => (
        <rect
          key={i}
          className={i === 0 ? 'section-glyph-slab is-top' : 'section-glyph-slab'}
          x="10"
          y={12 + i * slab}
          width="20"
          height={slab}
        />
      ))}
      <path className="section-glyph-ground" d="M5 34.5h30" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="project-chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

export function ProjectList() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    api
      .listProjects()
      .then(setProjects, (e: Error) => setError(`Could not load projects: ${e.message}`));

  useEffect(() => {
    void load();
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const project = await api.createProject({ name: name.trim() });
      window.location.hash = projectHref(project.id);
    } catch (err) {
      setError(`Could not create the project: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  const remove = async (p: ProjectSummary) => {
    if (
      !window.confirm(`Delete "${p.name}" with all its floors and images? This cannot be undone.`)
    ) {
      return;
    }
    try {
      await api.deleteProject(p.id);
      await load();
    } catch (err) {
      setError(`Could not delete the project: ${(err as Error).message}`);
    }
  };

  return (
    <div className="page project-list">
      <header className="page-head">
        <h1>Projects</h1>
        <p className="lede">
          One project per house. Upload a plan for each floor, trace the walls, and see the house in
          3D.
        </p>
      </header>

      <form className="create-project" onSubmit={create}>
        <label className="create-project-label" htmlFor="new-project-name">
          New project
        </label>
        <div className="create-project-row">
          <input
            id="new-project-name"
            className="input"
            aria-label="New project name"
            placeholder="House name, for example 12 Elm Street"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            <PlusIcon />
            {busy ? 'Creating...' : 'Create project'}
          </button>
        </div>
      </form>

      {error ? (
        <p className="banner banner-error page-banner" role="alert">
          {error}
        </p>
      ) : null}

      {projects === null ? (
        error ? null : (
          <p className="loading" aria-live="polite">
            Loading projects...
          </p>
        )
      ) : projects.length === 0 ? (
        <div className="empty empty-projects">
          <SectionGlyph floors={1} />
          <p>No projects yet. Name your first house above to start.</p>
        </div>
      ) : (
        <section className="register" aria-labelledby="register-heading">
          <h2 id="register-heading" className="register-head">
            {projects.length} {projects.length === 1 ? 'house' : 'houses'}
          </h2>
          <ul className="projects">
            {projects.map((p) => (
              <li key={p.id}>
                <SectionGlyph floors={p.floorCount} />
                <div className="project-text">
                  <a className="project-name" href={projectHref(p.id)}>
                    {p.name}
                  </a>
                  <span className="muted num">
                    {p.floorCount} {p.floorCount === 1 ? 'floor' : 'floors'}, edited{' '}
                    {updated.format(new Date(p.updatedAt))}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-danger project-delete"
                  aria-label={`Delete ${p.name}`}
                  onClick={() => void remove(p)}
                >
                  Delete
                </button>
                <ChevronIcon />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
