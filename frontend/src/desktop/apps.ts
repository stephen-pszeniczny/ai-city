// The apps on each building's desktop (its modules, spec section 7).
// Built so far: Mission Control's To-do, Daily plan, Sunday check-in and Grocery list, and the Vault's
// Income, Side work and Statements, and Opportunity Office's Platforms and Log.
// All six of Flight School's apps are ready: Skills, Monthly log, Competencies,
// Archive, Resume and Study.
// Every other building is under construction.
import type { BuildingId } from "../api";
import type { IconName } from "../ui/iconNames.ts";

export type App = { id: string; name: string; ready: boolean; icon: IconName };

const MISSION_CONTROL: readonly App[] = [
  { id: "todo", name: "To-do", ready: true, icon: "check" },
  { id: "plan", name: "Daily plan", ready: true, icon: "sun" },
  { id: "checkin", name: "Sunday check-in", ready: true, icon: "calendar" },
  { id: "grocery", name: "Grocery list", ready: true, icon: "cart" },
  { id: "projects", name: "Projects", ready: false, icon: "tools" },
];

// Income first: it's the app open when the Vault computer is first opened.
const VAULT: readonly App[] = [
  { id: "income", name: "Income", ready: true, icon: "dollar" },
  { id: "sidework", name: "Side work", ready: true, icon: "timer" },
  { id: "statements", name: "Statements", ready: true, icon: "statement" },
];

// Platforms first: the roster is the core of Opportunity Office.
const OPPORTUNITY_OFFICE: readonly App[] = [
  { id: "platforms", name: "Platforms", ready: true, icon: "satellite" },
  { id: "log", name: "Log", ready: true, icon: "pencil" },
];

// Skills first: the skills web is Flight School's front door.
const FLIGHT_SCHOOL: readonly App[] = [
  { id: "skills", name: "Skills", ready: true, icon: "spark" },
  { id: "monthly", name: "Monthly log", ready: true, icon: "pencil" },
  { id: "competencies", name: "Competencies", ready: true, icon: "target" },
  { id: "archive", name: "Archive", ready: true, icon: "archive" },
  { id: "resume", name: "Resume", ready: true, icon: "lines" },
  { id: "study", name: "Study", ready: true, icon: "clock" },
];

export function appsFor(id: BuildingId): App[] {
  if (id === "planner") return MISSION_CONTROL.map((a) => ({ ...a }));
  if (id === "finance") return VAULT.map((a) => ({ ...a }));
  if (id === "jobs") return OPPORTUNITY_OFFICE.map((a) => ({ ...a }));
  if (id === "career") return FLIGHT_SCHOOL.map((a) => ({ ...a }));
  return [{ id: "construction", name: "Under construction", ready: false, icon: "construction" }];
}
