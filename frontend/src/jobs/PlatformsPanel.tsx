// Opportunity Office's Platforms page: the weekly check. Opening a platform is the
// check; the week's goal is every platform that counts, checked once, Monday to Sunday.
// Nothing is fetched from any platform: Open only opens its login page.
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  checkPlatform,
  getPlatforms,
  removeProject,
  setPlatformStatus,
  type PlatformCard,
} from "../api";
import { Skeleton } from "../ui/Kit";
import { runUndo } from "../vault/undo";
import { groupPlatforms, nextToOpen } from "./jobs";
import { JobsGate } from "./JobsGate";
import { PlatformRow } from "./PlatformRow";
import { ProjectForm } from "./ProjectForm";
import { useOpenPlatform } from "./useOpenPlatform";
import { WeekGoal } from "./WeekGoal";
import "./platformsPage.css";

export function PlatformsPanel() {
  return (
    <JobsGate>
      <Platforms />
    </JobsGate>
  );
}

function Platforms() {
  const list = useQuery({ queryKey: ["jobs-platforms"], queryFn: getPlatforms });
  const opener = useOpenPlatform();
  const [finding, setFinding] = useState<string | null>(null);

  const markApplied = useMutation({
    mutationFn: (card: PlatformCard) => setPlatformStatus(card.id, "applied"),
    onSuccess: async (_card, before) => {
      await opener.refresh();
      opener.undo.show(`${before.name} marked applied`, () => {
        void runUndo(
          () => setPlatformStatus(before.id, before.status),
          opener.refresh,
          (m) => opener.setError(m),
        );
      });
    },
    onError: (err: Error) => opener.setError(err.message),
  });

  if (list.isPending) return <Skeleton lines={6} />;
  if (list.isError) {
    return (
      <p className="sw-error" role="alert">
        {list.error.message}
      </p>
    );
  }
  const { platforms, week, refresh, current_resume_label: resume } = list.data;
  const groups = groupPlatforms(platforms);
  const row = (card: PlatformCard) => (
    <PlatformRow
      key={card.id}
      card={card}
      onOpen={opener.open}
      onFound={(c) => setFinding(c.id)}
      onMarkApplied={(c) => markApplied.mutate(c)}
    >
      {finding === card.id && (
        <div className="pf-found">
          <ProjectForm
            platforms={platforms}
            platformId={card.id}
            onSaved={(project) => {
              setFinding(null);
              // Logging a find counts as this week's check (it upgrades the Open check).
              checkPlatform(card.id, "found")
                .then(opener.refresh)
                .then(() => {
                  // Take back the project (only while still "found"); the check stays.
                  opener.undo.show(`${project.title || "Project"} logged`, () => {
                    void runUndo(
                      () => removeProject(project.id),
                      opener.refresh,
                      (m) => opener.setError(m),
                    );
                  });
                })
                .catch((err: Error) => opener.setError(err.message));
            }}
            onCancel={() => setFinding(null)}
          />
        </div>
      )}
    </PlatformRow>
  );

  return (
    <div className="sw platforms">
      {opener.node}
      <WeekGoal
        week={week}
        next={nextToOpen(platforms)}
        toCheck={groups.toCheck.length}
        refresh={refresh.length}
        resume={resume}
        onOpenNext={opener.open}
      />
      {groups.toCheck.length > 0 && (
        <section aria-labelledby="pf-tocheck">
          <h3 id="pf-tocheck" className="pf-h">
            To check
          </h3>
          <ul className="pf-list">{groups.toCheck.map(row)}</ul>
        </section>
      )}
      {groups.checked.length > 0 && (
        <section aria-labelledby="pf-checked">
          <h3 id="pf-checked" className="pf-h">
            Checked this week
          </h3>
          <ul className="pf-list">{groups.checked.map(row)}</ul>
        </section>
      )}
      {groups.notCounted.length > 0 && (
        <section aria-labelledby="pf-skip">
          <h3 id="pf-skip" className="pf-h">
            Not counted
          </h3>
          <ul className="pf-list">{groups.notCounted.map(row)}</ul>
        </section>
      )}
    </div>
  );
}
