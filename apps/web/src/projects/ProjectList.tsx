import type { ProjectSummary } from '@floorplan/plan-schema';
import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api/client';
import { projectHref } from '../useHashRoute';

const updated = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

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
    <div className="project-list">
      <h1>Projects</h1>
      <p className="lede">
        One project per house. Upload a plan for each floor, trace the walls, and see the house in
        3D.
      </p>
      <form className="create-project" onSubmit={create}>
        <input
          className="input"
          aria-label="New project name"
          placeholder="House name, for example 12 Elm Street"
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
          {busy ? 'Creating...' : 'Create project'}
        </button>
      </form>
      {error ? (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      ) : null}
      {projects === null ? (
        error ? null : (
          <p className="loading">Loading projects...</p>
        )
      ) : projects.length === 0 ? (
        <div className="empty">No projects yet. Name your first house above to start.</div>
      ) : (
        <ul className="projects">
          {projects.map((p) => (
            <li key={p.id}>
              <a className="project-name" href={projectHref(p.id)}>
                {p.name}
              </a>
              <span className="muted num">
                {p.floorCount} {p.floorCount === 1 ? 'floor' : 'floors'}, edited{' '}
                {updated.format(new Date(p.updatedAt))}
              </span>
              <button
                type="button"
                className="btn btn-danger"
                aria-label={`Delete ${p.name}`}
                onClick={() => void remove(p)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
