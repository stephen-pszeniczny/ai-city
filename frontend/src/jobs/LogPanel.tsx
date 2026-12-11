// Opportunity Office's log: projects found on platforms, open ones first, each with
// its pay (and the other currency), hours a week and one tap to move it on. Logging a
// project offers an Undo that takes it back while it is still "found".
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  getPlatforms,
  getProjects,
  removeProject,
  setProjectStatus,
  type ProjectStatus,
  type ProjectView,
} from "../api";
import { Chip, GlassPanel, Skeleton, Tile } from "../ui/Kit";
import { useUndoToast } from "../ui/KitMotion";
import { runUndo } from "../vault/undo";
import { nextProjectStatuses, payText } from "./jobs";
import { JobsGate } from "./JobsGate";
import { PROJECT_STATUS } from "./labels";
import { ProjectForm } from "./ProjectForm";
import "./logPage.css";

export function LogPanel() {
  return (
    <JobsGate>
      <Log />
    </JobsGate>
  );
}

function Log() {
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const undo = useUndoToast();
  const projects = useQuery({ queryKey: ["jobs-projects"], queryFn: getProjects });
  const platforms = useQuery({ queryKey: ["jobs-platforms"], queryFn: getPlatforms });
  if (projects.isPending || platforms.isPending) return <Skeleton lines={5} />;
  if (projects.isError || platforms.isError)
    return (
      <p className="sw-error" role="alert">
        {(projects.error ?? platforms.error)?.message}
      </p>
    );
  const open = projects.data.projects.filter((p) => !["rejected", "ended"].includes(p.status));
  const finished = projects.data.projects.filter((p) => ["rejected", "ended"].includes(p.status));
  const refresh = () =>
    Promise.all(
      ["jobs-projects", "sidework", "jobs-platforms"].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );

  function saved(project: ProjectView) {
    setAdding(false);
    setUndoError(null);
    undo.show(`${project.title || "Project"} logged`, () => {
      void runUndo(() => removeProject(project.id), refresh, (m) => setUndoError(m));
    });
  }

  return (
    <div className="sw logpage">
      {undo.node}
      <div className="logpage__top">
        <Tile label="Open projects" value={open.length} />
        <Tile label="Active" value={open.filter((p) => p.status === "active").length} />
        <Tile label="Pay floor" value={`$${projects.data.floor_usd} USD/hr`} />
        {!adding && (
          <button type="button" className="logpage__add" onClick={() => setAdding(true)}>
            + Log a project
          </button>
        )}
      </div>
      {undoError && (
        <p className="sw-error" role="alert">
          {undoError}
        </p>
      )}
      {adding && (
        <GlassPanel className="logpage__form">
          <ProjectForm
            platforms={platforms.data.platforms}
            onSaved={saved}
            onCancel={() => setAdding(false)}
          />
        </GlassPanel>
      )}
      <ProjectList label="Open" projects={open} />
      {finished.length > 0 && <ProjectList label="Finished" projects={finished} />}
      {projects.data.projects.length === 0 && !adding && <p className="sw-note">Nothing logged</p>}
    </div>
  );
}

function ProjectList({ label, projects }: { label: string; projects: ProjectView[] }) {
  if (projects.length === 0) return null;
  return (
    <section aria-label={label}>
      <h3 className="pf-h">{label}</h3>
      <ul className="pf-list">
        {projects.map((p) => (
          <ProjectRow key={p.id} project={p} />
        ))}
      </ul>
    </section>
  );
}

function ProjectRow({ project }: { project: ProjectView }) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: (status: ProjectStatus) => setProjectStatus(project.id, status),
    onSuccess: () => {
      setError(null);
      void client.invalidateQueries({ queryKey: ["jobs-projects"] });
      void client.invalidateQueries({ queryKey: ["sidework"] });
      void client.invalidateQueries({ queryKey: ["jobs-platforms"] });
    },
    onError: (err: Error) => setError(err.message),
  });
  const next = nextProjectStatuses(project.status);
  return (
    <li>
      <GlassPanel className={`pf-row logpage__row logpage__row--${project.status}`}>
        <div className="pf-row__line">
          <strong className="logpage__title">{project.title}</strong>
          <div className="pf-mid">
            <Chip tone={project.status === "active" ? "good" : "default"}>
              {PROJECT_STATUS[project.status]}
            </Chip>
            <Chip>{project.platform_name}</Chip>
            <Chip>{payText(project)}</Chip>
            {project.hours_per_week !== null && <Chip>{project.hours_per_week} hrs/wk</Chip>}
            {project.flags.includes("below_floor") && <Chip tone="warn">Below floor</Chip>}
          </div>
          {next.length > 0 && (
            <div className="pf-act">
              {next.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={s === "rejected" ? "logpage__quiet" : undefined}
                  onClick={() => move.mutate(s as ProjectStatus)}
                  disabled={move.isPending}
                >
                  {PROJECT_STATUS[s as ProjectStatus]}
                </button>
              ))}
            </div>
          )}
        </div>
        {error && (
          <p className="sw-error" role="alert">
            {error}
          </p>
        )}
      </GlassPanel>
    </li>
  );
}
