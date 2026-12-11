// The Opportunity Office check round, inside the Sunday check-in: the platforms still to
// check this week, as the same rows as the Platforms page. Opening one is the check (with
// Undo). Hidden detail: "Not set up" when Opportunity Office has no [jobs] settings.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { ApiError, getPlatforms } from "../api";
import { goalText } from "./jobs";
import { JobsGate } from "./JobsGate";
import { PlatformRow } from "./PlatformRow";
import { ProjectForm } from "./ProjectForm";
import { checkPlatform } from "../api";
import { useOpenPlatform } from "./useOpenPlatform";
import "./platformsPage.css";

export function CheckRound() {
  return (
    <section aria-labelledby="ci-jobs">
      <h3 id="ci-jobs" className="checkin__h">
        Platforms to check
      </h3>
      <JobsGate>
        <Round />
      </JobsGate>
    </section>
  );
}

function Round() {
  const list = useQuery({ queryKey: ["jobs-platforms"], queryFn: getPlatforms, retry: false });
  const opener = useOpenPlatform();
  const [finding, setFinding] = useState<string | null>(null);

  if (list.isPending) return <p className="plan__note">Loading…</p>;
  if (list.isError) {
    if (list.error instanceof ApiError && list.error.status === 400) {
      return <p className="plan__note">Not set up</p>;
    }
    return (
      <p className="sw-error" role="alert">
        {list.error.message}
      </p>
    );
  }
  const { week, platforms } = list.data;
  const due = platforms.filter((c) => c.counts && c.due);

  return (
    <div className="sw checkround">
      {opener.node}
      <p className="plan__note">{goalText(week.checked, week.counted)} checked this week</p>
      {due.length === 0 ? (
        <p className="plan__note">All checked this week</p>
      ) : (
        <ul className="pf-list" aria-label="Platforms to check">
          {due.map((card) => (
            <PlatformRow
              key={card.id}
              card={card}
              onOpen={opener.open}
              onFound={(c) => setFinding(c.id)}
              showStrip={false}
            >
              {finding === card.id && (
                <div className="pf-found">
                  <ProjectForm
                    platforms={platforms}
                    platformId={card.id}
                    onSaved={() => {
                      setFinding(null);
                      checkPlatform(card.id, "found")
                        .then(opener.refresh)
                        .catch((err: Error) => opener.setError(err.message));
                    }}
                    onCancel={() => setFinding(null)}
                  />
                </div>
              )}
            </PlatformRow>
          ))}
        </ul>
      )}
    </div>
  );
}
