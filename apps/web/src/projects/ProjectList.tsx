import type { ProjectSummary } from '@floorplan/plan-schema';
import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api/client';
import { projectHref } from '../useHashRoute';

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
      setError(`Could not create project: ${(err as Error).message}`);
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
      setError(`Could not delete project: ${(err as Error).message}`);
    }
  };

  return (
    <div className="project-list">
      <form className="create-project" onSubmit={create}>
        <input
          aria-label="New project name"
          placeholder="New project name"
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={busy || !name.trim()}>
          Create project
        </button>
      </form>
      {error ? <p className="banner banner-error">{error}</p> : null}
      {projects === null ? (
        <p>Loading projects...</p>
      ) : projects.length === 0 ? (
        <p>No projects yet. Create one to upload a floor plan.</p>
      ) : (
        <ul className="projects">
          {projects.map((p) => (
            <li key={p.id}>
              <a href={projectHref(p.id)}>{p.name}</a>
              <span className="muted">
                {p.floorCount} {p.floorCount === 1 ? 'floor' : 'floors'}, updated{' '}
                {new Date(p.updatedAt).toLocaleString()}
              </span>
              <button type="button" className="link-danger" onClick={() => void remove(p)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
