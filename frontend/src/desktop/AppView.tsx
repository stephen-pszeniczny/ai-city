// The open app's content: the app switch moved here unchanged from the old Desktop.
import { ArchiveApp } from "../career/archive/ArchiveApp";
import { CompetenciesApp } from "../career/competencies/CompetenciesApp";
import { MonthlyLogApp } from "../career/log/MonthlyLogApp";
import { ResumeApp } from "../career/resume/ResumeApp";
import { SkillsApp } from "../career/SkillsApp";
import { StudyApp } from "../career/study/StudyApp";
import { CheckinPanel } from "../plan/CheckinPanel";
import { GroceryPanel } from "../plan/GroceryPanel";
import { LogPanel } from "../jobs/LogPanel";
import { PlatformsPanel } from "../jobs/PlatformsPanel";
import { PlanPanel } from "../plan/PlanPanel";
import { TodoPanel } from "../todo/TodoPanel";
import { IncomePanel } from "../vault/IncomePanel";
import { SideWorkPanel } from "../vault/SideWorkPanel";
import { StatementsPanel } from "../vault/StatementsPanel";
import type { BuildingId } from "../api";

/** The skills web fills the whole pane, edge to edge. */
export function isFullBleed(id: BuildingId, openApp: string): boolean {
  return id === "career" && openApp === "skills";
}

export function AppView({ id, name, openApp }: { id: BuildingId; name: string; openApp: string }) {
  const skillsWeb = isFullBleed(id, openApp);
  return (
    <>
      {skillsWeb ? (
        <SkillsApp />
      ) : openApp === "todo" ? (
        <TodoPanel page />
      ) : openApp === "plan" ? (
        <PlanPanel />
      ) : openApp === "checkin" ? (
        <CheckinPanel />
      ) : openApp === "grocery" ? (
        <GroceryPanel page />
      ) : openApp === "sidework" ? (
        <SideWorkPanel />
      ) : openApp === "income" ? (
        <IncomePanel />
      ) : openApp === "statements" ? (
        <StatementsPanel />
      ) : openApp === "platforms" ? (
        <PlatformsPanel />
      ) : openApp === "monthly" ? (
        <MonthlyLogApp />
      ) : openApp === "competencies" ? (
        <CompetenciesApp />
      ) : openApp === "archive" ? (
        <ArchiveApp />
      ) : openApp === "resume" ? (
        <ResumeApp />
      ) : openApp === "study" ? (
        <StudyApp />
      ) : openApp === "log" ? (
        <LogPanel />
      ) : (
        <UnderConstruction name={name} />
      )}
    </>
  );
}

function UnderConstruction({ name }: { name: string }) {
  return (
    <div className="construction">
      <h2>Under construction</h2>
      <p>{name}'s screens arrive in a later phase.</p>
      <div className="construction__stripes" aria-hidden="true" />
    </div>
  );
}
