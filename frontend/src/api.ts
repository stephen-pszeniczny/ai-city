// Talking to the backend. Every API call goes through here.
//
// Each call either returns the backend's answer, typed, or throws an ApiError
// carrying the HTTP status and a message fit to show on screen.

export type Health = { status: string };

export type Mode = "sample" | "personal";

/** The nine generic building IDs (same order as the backend). Names come from settings. */
export type BuildingId =
  | "planner"
  | "finance"
  | "jobs"
  | "career"
  | "mail"
  | "relationships"
  | "projects"
  | "gym"
  | "library";

export type Building = { id: BuildingId; name: string };

export type Category = "work" | "side_work" | "personal" | "city";
export type TaskStatus = "open" | "done" | "archived";
export type ListFilter = TaskStatus | "all";

/** A task as the backend sends it. Times are UTC ("2026-11-15T21:00:00Z"). */
export type Task = {
  id: number;
  title: string;
  notes: string;
  category: Category;
  goal_date: string | null; // "2026-12-01"
  reminder_at: string | null; // local time, "2026-11-30T09:00"
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  stale: boolean;
};

export type NewTask = {
  title: string;
  category: Category;
  notes?: string;
  goal_date?: string | null;
  reminder_at?: string | null;
};

/** Only the fields included are changed. null clears goal_date or reminder_at. */
export type TaskEdit = Partial<{
  title: string;
  category: Category;
  notes: string;
  goal_date: string | null;
  reminder_at: string | null;
}>;

export type HistoryKind = "created" | "edited" | "completed" | "reopened" | "archived";

export type HistoryEvent = {
  at: string;
  kind: HistoryKind;
  changes: Record<string, [unknown, unknown]>;
};

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

// --- Calls -------------------------------------------------------------------

export const getHealth = () => request<Health>("GET", "/api/health");

/** The belt's data rockets still to fly: a route and an id each, oldest first, at most 20. The server reads its own current mode (`mode` only keeps cached answers apart). */
export const getBeltEvents = (after: number, mode: Mode) =>
  request<{
    events: { id: number; route: "career>jobs" | "jobs>finance" }[];
    latest: number;
    /** The mode the server read (its own current one), which can differ from the one asked about. */
    mode: Mode;
  }>("GET", `/api/belt/events?after=${Math.max(0, Math.floor(after))}&mode=${mode}`);

export const getMode = async (): Promise<Mode> =>
  (await request<{ mode: Mode }>("GET", "/api/mode")).mode;

/** Switch modes. Going to Personal waits for Touch ID; a refusal throws ApiError. */
export const setMode = async (mode: Mode): Promise<Mode> => {
  const now = (await request<{ mode: Mode }>("PUT", "/api/mode", { mode })).mode;
  forgetVaultKey(); // the engine locks the Vault on any switch, so the old key is dead
  forgetCareerKey(); // the same for Flight School
  forgetJobsKey(); // and for Opportunity Office
  return now;
};

export const getBuildings = () => request<Building[]>("GET", "/api/buildings");

/** Day or night where the settings say; times are ISO 8601 with their offset. */
export type Daylight = {
  is_night: boolean;
  sunrise: string | null;
  sunset: string | null;
  next_change: string;
  /** 0 new moon, 0.5 full. */
  moon_phase: number;
};

export const getDaylight = () => request<Daylight>("GET", "/api/daylight");

/** Something needing attention: a task's reminder has come due, last month's
 * statement is waiting to be imported ("statement", no task), or the coming week
 * isn't planned yet ("checkin", no task), or a routine still has unticked items
 * ("routine", no task). */
export type NotificationItem = {
  id: number;
  kind: "reminder" | "statement" | "checkin" | "routine";
  task_id: number | null;
  title: string;
  /** The reminder's local time, "2026-11-30T09:00". */
  due_at: string;
  /** The shuttle has already flown for it. */
  seen: boolean;
};
/** The list comes with the mode it belongs to; seen and dismiss send that mode back. */
export type NotificationList = { mode: Mode; items: NotificationItem[] };

/** looking: this window has focus (the backend skips Mac notifications while you're looking). */
export async function getNotifications(looking: boolean): Promise<NotificationList> {
  await request<{ ok: boolean }>("POST", "/api/notifications/presence", { looking });
  return request<NotificationList>("GET", "/api/notifications");
}

export const markSeen = (id: number, mode: Mode) =>
  request<{ ok: boolean }>("POST", `/api/notifications/${id}/seen`, { mode });

export const dismissNotification = (id: number, mode: Mode) =>
  request<{ ok: boolean }>("POST", `/api/notifications/${id}/dismiss`, { mode });

export const listTasks = (filter: ListFilter = "open") =>
  request<Task[]>("GET", `/api/tasks?status=${filter}`);

export const getTask = (id: number) => request<Task>("GET", `/api/tasks/${id}`);

export const createTask = (task: NewTask) => request<Task>("POST", "/api/tasks", task);

export const editTask = (id: number, changes: TaskEdit) =>
  request<Task>("PATCH", `/api/tasks/${id}`, changes);

export const completeTask = (id: number) => request<Task>("POST", `/api/tasks/${id}/complete`);
export const reopenTask = (id: number) => request<Task>("POST", `/api/tasks/${id}/reopen`);
export const archiveTask = (id: number) => request<Task>("POST", `/api/tasks/${id}/archive`);

export const getHistory = (id: number) =>
  request<HistoryEvent[]>("GET", `/api/tasks/${id}/history`);

// --- Mission Control: Daily plan ---------------------------------------------------

export type PlanKind = "work" | "commute" | "gym" | "event" | "side_work" | "build" | "other";
export type GymStatus = "planned" | "done" | "skipped";

/** One block of a saved week. Days are "2026-11-25"; times are local "09:00". */
export type PlanBlock = {
  id: number;
  day: string;
  start: string;
  end: string;
  title: string;
  kind: PlanKind;
  source: "settings" | "added";
  status: GymStatus; // removed blocks are never sent
  edited: boolean;
};

export type PlanWeek = {
  configured: boolean; // false: no [plan] section in the settings file
  week_start: string; // a Monday
  today: string;
  exists: boolean; // false: not saved (and not created)
  checked_in: boolean;
  grocery_day: string | null;
  days: { day: string; blocks: PlanBlock[] }[]; // seven days, or none when not saved
};

/** A one-tap chip at the Sunday check-in. day is a date of the target week, or null to pick. */
export type UsualEvent = {
  title: string;
  kind: PlanKind;
  day: string | null;
  start: string;
  end: string;
};

/** Which week the Sunday check-in plans, and whether it's due (the badge). */
export type CheckinStatus = {
  configured: boolean;
  week_start: string;
  due: boolean;
  checked_in: boolean;
  opens: string;
  usual_events: UsualEvent[];
};

export type CheckinWeek = PlanWeek & { usual_events: UsualEvent[] };

export type NewPlanBlock = {
  week_start: string;
  day: string;
  start: string;
  end: string;
  title: string;
  kind: PlanKind;
};

export type PlanBlockEdit = Partial<Pick<PlanBlock, "day" | "start" | "end" | "title" | "kind">>;

export const getPlanWeek = (start?: string) =>
  request<PlanWeek>("GET", start ? `/api/plan/week?start=${start}` : "/api/plan/week");
export const openPlanWeek = (start: string) =>
  request<PlanWeek>("POST", `/api/plan/week/${start}/open`);
export const rebuildPlanWeek = (start: string) =>
  request<PlanWeek>("POST", `/api/plan/week/${start}/rebuild`);
export const addPlanBlock = (block: NewPlanBlock) =>
  request<PlanBlock>("POST", "/api/plan/blocks", block);
export const editPlanBlock = (id: number, changes: PlanBlockEdit) =>
  request<PlanBlock>("PATCH", `/api/plan/blocks/${id}`, changes);
export const removePlanBlock = (id: number) =>
  request<PlanBlock>("POST", `/api/plan/blocks/${id}/remove`);
export const setGym = (id: number, status: GymStatus) =>
  request<PlanBlock>("POST", `/api/plan/blocks/${id}/gym`, { status });

// --- Mission Control: grocery list ---------------------------------------------------

export type GroceryItem = { id: number; name: string; ticked: boolean };
/** Unticked items first; open is how many are unticked. */
export type GroceryList = { items: GroceryItem[]; open: number };

export const getGrocery = () => request<GroceryList>("GET", "/api/grocery");
export const addGrocery = (name: string) => request<GroceryItem>("POST", "/api/grocery", { name });
export const tickGrocery = (id: number, ticked: boolean) =>
  request<GroceryItem>("POST", `/api/grocery/${id}/tick`, { ticked });
export const removeGrocery = (id: number) =>
  request<{ removed: boolean }>("POST", `/api/grocery/${id}/remove`);
export const clearTickedGrocery = () =>
  request<{ cleared: number }>("POST", "/api/grocery/clear-ticked");

// --- Mission Control: routines -------------------------------------------------------

export type RoutineItem = { name: string; ticked: boolean };

/** One routine on today: its items in settings order. Times are local "19:00". */
export type RoutineDay = {
  id: string;
  title: string;
  shows_from: string;
  remind_at: string | null;
  items: RoutineItem[];
  done: number;
  total: number;
};

export type RoutinesToday = { today: string; routines: RoutineDay[] };

export const getRoutines = () => request<RoutinesToday>("GET", "/api/plan/routines");
export const tickRoutine = (id: string, item: string, ticked: boolean) =>
  request<RoutineDay>("POST", `/api/plan/routines/${id}/tick`, { item, ticked });

export const getCheckin = () => request<CheckinStatus>("GET", "/api/plan/checkin");
/** Opens (creates if needed) the week the check-in plans; with start, that week instead. */
export const openCheckin = (start?: string) =>
  request<CheckinWeek>(
    "POST",
    start ? `/api/plan/checkin/open?start=${start}` : "/api/plan/checkin/open",
  );
export const setGroceryDay = (weekStart: string, day: string | null) =>
  request<PlanWeek>("POST", `/api/plan/week/${weekStart}/grocery-day`, { day });
export const finishCheckin = (weekStart: string) =>
  request<PlanWeek>("POST", `/api/plan/week/${weekStart}/checkin`);

// --- Plumbing ----------------------------------------------------------------

// --- The Vault's Side work (spec: docs/superpowers/specs/2026-11-18-vault-side-work-design.md)

export type GroupStatus = "waiting" | "overdue" | "paid" | "no_schedule";
export type Currency = "CAD" | "USD";

export type SideWorkEntry = {
  id: number;
  worked_on: string;
  company: string | null;
  role: string | null;
  hours: string | null;
  hundredths: number | null;
  rate_cents: number | null;
  currency: Currency;
  expected_cents: number | null;
};

export type SideWorkPayment = {
  id: number;
  kind: "pay" | "bonus" | "extra";
  company: string | null;
  received_on: string;
  amount_cents: number;
  currency: Currency;
  rate: string | null;
  rate_date: string | null;
  received_cad_cents: number | null;
  includes_bonus: boolean;
  bonus_cents: number | null;
  notes: string | null;
  deposit_id: number | null;
};

export type SideWorkGroup = {
  company: string | null;
  company_name: string | null;
  schedule_id: string | null;
  period: [string, string] | null;
  window: [string, string] | null;
  status: GroupStatus;
  entries: SideWorkEntry[];
  expected_cad_cents: number | null;
  expected_is_partial: boolean;
  expected_is_estimate: boolean;
  payment: SideWorkPayment | null;
  difference_cad_cents: number | null;
  bonus_cad_cents: number | null;
};

export type SideWorkView = {
  summary: {
    month_received_cad_cents: number;
    still_expected_cad_cents: number;
    year_received_cad_cents: number;
    set_aside_cad_cents: number;
    set_aside_percent: string;
    set_aside_is_placeholder: boolean;
    rates_pending: boolean;
  };
  schedules: { id: string; name: string }[];
  /** Opportunity Office platforms with an active project, offered as companies. */
  active_platforms: string[];
  groups: SideWorkGroup[];
  bonuses: SideWorkPayment[];
  extras: SideWorkPayment[];
};

export type NewEntry = {
  worked_on: string;
  company?: string | null;
  role?: string | null;
  hours?: string | null;
  rate?: string | null;
  currency: Currency;
};

export type NewPayment = {
  kind: "pay" | "bonus" | "extra";
  company?: string | null;
  received_on: string;
  amount: string;
  currency: Currency;
  entry_ids: number[];
  includes_bonus?: boolean;
  bonus?: string | null;
  notes?: string | null;
};

export type PaymentEdit = { includes_bonus: boolean; bonus: string | null; notes: string | null };

// --- The Vault's income (part B) ---

export type SourceCents = { key: string; name: string; cents: number };

export type IncomeView = {
  month: {
    month: string;
    gross_cents: number;
    net_cents: number;
    gross_missing: boolean;
    goal_cents: number;
    employer_match_cents: number;
    by_source: SourceCents[];
    /** This month's main-job gross (net where gross isn't typed) and all side income. */
    main_job_gross_cents: number;
    side_gross_cents: number;
    /** What to call the main job in the month's rows ("Main job" in Sample mode). */
    main_job_label: string;
  };
  months: { month: string; by_source: SourceCents[]; total_cents: number }[];
  /** This calendar year so far, by the same gross and net rules as the month. */
  year: {
    year: number;
    gross_cents: number;
    net_cents: number;
    main_job_gross_cents: number;
    side_gross_cents: number;
  };
  platforms: {
    id: string;
    name: string;
    hours: string;
    received_cad_cents: number;
    rate_cad_cents: number | null;
  }[];
  set_aside: { cents: number; percent: string; is_placeholder: boolean };
  main_job_pay: MainJobPay[];
};

/** One main-job pay: typed in on payday, or from a statement deposit. */
export type MainJobPay = {
  id: number;
  /** The payday (the typed date, kept when a statement confirms it). */
  day: string;
  net_cents: number;
  gross_cents: number | null;
  rrsp_cents: number | null;
  match_cents: number | null;
  deductions_cents: number | null;
  notes: string | null;
  /** A statement deposit has confirmed it, or (older pay) it was checked by hand. */
  confirmed: boolean;
  checked_by_hand: boolean;
};

export type MainJobAdd = {
  paid_on: string;
  net: string;
  gross: string | null;
  rrsp: string | null;
  match: string | null;
  notes: string | null;
};

/** Stub details replace what's there; paid_on and net only change before confirmation. */
export type MainJobEdit = {
  paid_on?: string | null;
  net?: string | null;
  gross: string | null;
  rrsp: string | null;
  match: string | null;
  notes: string | null;
};

export type Proposal = {
  kind: "week" | "bonus" | "link" | "unmatched";
  week_start: string | null;
  payment_id: number | null;
  check_amount: boolean;
  payment?: { received_on: string; amount_cents: number; currency: Currency };
};

export type PreviewRow = { ref: string; day: string; amount_cents: number };

export type MainJobProposal = {
  kind: "link" | "new";
  pay_id: number | null;
  pay: { paid_on: string; net_cents: number } | null;
  /** Near the typed pay's date but more than 1% off: likely a typo, check it. */
  check_amount: boolean;
};

export type StatementPreview = {
  token: string;
  first_day: string;
  last_day: string;
  main_job: (PreviewRow & { proposal: MainJobProposal })[];
  /** Main-job pay typed in and not yet confirmed, to link a deposit to by hand. */
  typed_pay: { id: number; paid_on: string; net_cents: number }[];
  platform: (PreviewRow & { schedule_id: string; proposal: Proposal })[];
  other_income: PreviewRow[];
  weeks: { schedule_id: string; start: string; window: [string, string] }[];
  hand_payments: {
    id: number;
    schedule_id: string;
    received_on: string;
    amount_cents: number;
    currency: Currency;
  }[];
  already_imported: number;
  spending: number;
  other_currency: number;
};

export type ConfirmBody = {
  token: string;
  main_job: {
    ref: string;
    action?: "new" | "link" | "skip";
    pay_id?: number | null;
    gross?: string | null;
    rrsp?: string | null;
    match?: string | null;
    notes?: string | null;
  }[];
  platform: {
    ref: string;
    action: "week" | "bonus" | "link" | "skip";
    week_start?: string | null;
    payment_id?: number | null;
    includes_bonus?: boolean;
    bonus?: string | null;
    notes?: string | null;
  }[];
  other_income: {
    ref: string;
    action: "add" | "skip";
    company?: string | null;
    notes?: string | null;
  }[];
};

export type StatementImport = {
  id: number;
  first_day: string;
  last_day: string;
  kept: number;
  duplicates: number;
  skipped: number;
  spending: number;
  created_at: string;
  can_undo: boolean;
};

// The Vault key from Touch ID lives only in this variable: never in storage,
// so a reload (or restart) asks for Touch ID again.
let vaultKey: string | null = null;

const lockListeners = new Set<() => void>();

/** Be told when the engine says the Vault is locked again (restart, mode switch). */
export function onVaultLocked(listener: () => void): () => void {
  lockListeners.add(listener);
  return () => lockListeners.delete(listener);
}

export const hasVaultKey = () => vaultKey !== null;
export const forgetVaultKey = () => {
  vaultKey = null;
};

/** Forgets the key and brings back the lock on any open Vault screen. */
export function dropVaultKey(): void {
  forgetVaultKey();
  lockListeners.forEach((listener) => listener());
}

export async function unlockVault(): Promise<void> {
  const { key } = await request<{ key: string | null }>("POST", "/api/vault/unlock");
  vaultKey = key;
}

async function vault<T>(method: string, path: string, body?: unknown): Promise<T> {
  return vaultAt<T>(method, `/api/vault/side-work${path}`, body);
}

async function vaultAt<T>(method: string, fullPath: string, body?: unknown): Promise<T> {
  try {
    return await request<T>(
      method,
      fullPath,
      body,
      vaultKey ? { "X-Vault-Key": vaultKey } : undefined,
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) dropVaultKey(); // locked again
    throw err;
  }
}

export const getSideWork = () => vault<SideWorkView>("GET", "");
export const refreshRates = () => vault<{ ok: boolean }>("POST", "/rates/refresh");
export const addEntry = (entry: NewEntry) => vault<SideWorkEntry>("POST", "/entries", entry);
export const archiveEntry = (id: number) => vault<unknown>("POST", `/entries/${id}/archive`);
export const recordPayment = (p: NewPayment) =>
  vault<{ id: number; kind: string }>("POST", "/payments", p);
export const removePayment = (id: number) => vault<unknown>("POST", `/payments/${id}/remove`);
export const setManualRate = (day: string, rate: string) =>
  vault<unknown>("PUT", `/rates/${day}`, { rate });
export const editPayment = (id: number, edit: PaymentEdit) =>
  vault<unknown>("PATCH", `/payments/${id}`, edit);

export const getIncome = () => vaultAt<IncomeView>("GET", "/api/vault/income");
export const addMainJob = (pay: MainJobAdd) =>
  vaultAt<MainJobPay>("POST", "/api/vault/income/main-job", pay);
export const archiveMainJob = (payId: number) =>
  vaultAt<unknown>("POST", `/api/vault/income/main-job/${payId}/archive`);
export const editMainJob = (payId: number, edit: MainJobEdit) =>
  vaultAt<MainJobPay>("PATCH", `/api/vault/income/main-job/${payId}`, edit);
export const undoStatement = (importId: number) =>
  vaultAt<{ removed: number }>("POST", `/api/vault/statements/${importId}/undo`);
export const listStatements = () => vaultAt<StatementImport[]>("GET", "/api/vault/statements");
export const confirmStatement = (body: ConfirmBody) =>
  vaultAt<{ import_id: number; kept: number; duplicates: number; skipped: number }>(
    "POST",
    "/api/vault/statements/confirm",
    body,
  );

/** Send a statement CSV as it is (the raw file) and get the proposals back. */
export async function previewStatement(csv: Blob | string): Promise<StatementPreview> {
  let response: Response;
  try {
    response = await fetch("/api/vault/statements/preview", {
      method: "POST",
      headers: { "Content-Type": "text/csv", ...(vaultKey ? { "X-Vault-Key": vaultKey } : {}) },
      body: csv,
    });
  } catch {
    throw new ApiError(0, "The engine isn't reachable. Is the backend running?");
  }
  if (!response.ok) {
    const err = new ApiError(response.status, await errorMessage(response));
    if (response.status === 403) dropVaultKey();
    throw err;
  }
  return (await response.json()) as StatementPreview;
}

/** Sample mode's made-up statement, for trying the import. */
export async function getSampleStatement(): Promise<string> {
  const response = await fetch("/api/vault/statements/sample.csv");
  if (!response.ok) throw new ApiError(response.status, await errorMessage(response));
  return response.text();
}

/** The Vault's belt badge: counts only, so no key is needed. */
export const getVaultBadge = () => request<{ text: string | null }>("GET", "/api/vault/badge");

// --- Belt XP ------------------------------------------------------------------

/** One building's XP. All zeros for a building not earning yet. */
export type BuildingXp = {
  id: BuildingId;
  earning: boolean;
  xp: number;
  level: number;
  level_start_xp: number; // xp can be under this after a correction
  next_level_xp: number; // the same as level_start_xp at the top level
  tier: number; // upgrades reached, 0 to 10
  seen_level: number;
  celebrated_tier: number;
  upgrade_waiting: boolean;
};

export type BeltXp = {
  level: number; // at least 1
  progress: number; // 0 to 1, towards the next belt level
  total_xp: number;
  seen_level: number;
};

export type XpView = { belt: BeltXp; buildings: BuildingXp[] };

/** Counts only, from every building, so it needs no Touch ID. */
export const getXp = () => request<XpView>("GET", "/api/xp");
/** The page has shown this level. */
export const markXpSeen = (key: BuildingId | "belt", level: number) =>
  request<void>("POST", "/api/xp/seen", { key, level });
/** The page has played this upgrade. */
export const markCelebrated = (id: BuildingId, tier: number) =>
  request<void>("POST", `/api/xp/${id}/celebrated`, { tier });

// --- Shared plumbing ----------------------------------------------------------

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  let response: Response;
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "The engine isn't reachable. Is the backend running?");
  }
  if (!response.ok) {
    throw new ApiError(response.status, await errorMessage(response));
  }
  if (response.status === 204) return undefined as T; // saved, with nothing to read
  return (await response.json()) as T;
}

/** Turn the backend's error body into one readable sentence. */
async function errorMessage(response: Response): Promise<string> {
  try {
    const { detail } = (await response.json()) as { detail?: unknown };
    if (typeof detail === "string") return detail;
    // Input-check errors arrive as a list: [{ loc: ["body", "title"], msg: "..." }, ...]
    if (Array.isArray(detail) && detail.length > 0) {
      return detail
        .map((d: { loc?: unknown[]; msg?: string }) => {
          const field = d.loc?.filter((part) => part !== "body").join(".");
          const msg = (d.msg ?? "is not valid").replace(/^Value error, /, "");
          return field ? `${field}: ${msg}` : msg;
        })
        .join(" ");
    }
  } catch {
    // Body wasn't JSON; fall through.
  }
  return `The engine answered with an error (${response.status}).`;
}

// --- Opportunity Office (the platform tracker) ----------------------------------------

export type PlatformStatus =
  "not_applied" | "applied" | "assessment" | "onboarding" | "active" | "paused" | "rejected";

export type PlatformCard = {
  id: string;
  name: string;
  url: string;
  status: PlatformStatus;
  status_at: string | null;
  last_checked_at: string | null;
  next_check_on: string | null;
  due: boolean;
  /** Applied, assessment, onboarding or active: part of the weekly goal. */
  counts: boolean;
  checked_this_week: boolean;
  /** Monday first: true on a day with a check. */
  week_days: boolean[];
  checks_total: number;
  finds_total: number;
  active_projects: number;
  pay_low_cents: number | null;
  pay_high_cents: number | null;
  pay_currency: "USD" | "CAD" | null;
  resume_label: string | null;
  domains: string[];
  assessments: string[];
  profile_updated_on: string | null;
  refresh_due: boolean;
};

export type ProjectStatus =
  "found" | "applied" | "assessment" | "accepted" | "rejected" | "active" | "ended";

export type ProjectView = {
  id: number;
  platform_id: string;
  platform_name: string;
  title: string;
  pay_cents: number | null;
  currency: "USD" | "CAD" | null;
  pay_usd_cents: number | null;
  pay_cad_cents: number | null;
  hours_per_week: number | null;
  status: ProjectStatus;
  found_on: string;
  status_at: string;
  flags: string[];
};

export type WeekSummary = {
  week_start: string;
  counted: number;
  checked: number;
  history: { week_start: string; counted: number; checked: number }[];
};

export type PlatformsView = {
  week: WeekSummary;
  platforms: PlatformCard[];
  due: PlatformCard[];
  refresh: PlatformCard[];
  /** Flight School's newest resume version (or the settings label until it has one). */
  current_resume_label: string | null;
};
export type ProjectsView = {
  projects: ProjectView[];
  rate: { value: string; date: string } | null;
  floor_usd: string;
  preferred_usd: string;
};
export type NewProject = {
  platform_id: string;
  title: string;
  pay_cents: number | null;
  currency: "USD" | "CAD" | null;
  hours_per_week: number | null;
};
export type ProfileEdit = Partial<
  Pick<
    PlatformCard,
    | "pay_low_cents"
    | "pay_high_cents"
    | "pay_currency"
    | "resume_label"
    | "domains"
    | "assessments"
    | "profile_updated_on"
  >
>;

// The Opportunity Office key from Touch ID: memory only, like the Vault's.
let jobsKey: string | null = null;
const jobsLockListeners = new Set<() => void>();

/** Be told when the engine says Opportunity Office is locked again. */
export function onJobsLocked(listener: () => void): () => void {
  jobsLockListeners.add(listener);
  return () => jobsLockListeners.delete(listener);
}

export const hasJobsKey = () => jobsKey !== null;
const forgetJobsKey = () => {
  jobsKey = null;
};

/** Forgets the key and brings back the lock on any open Opportunity Office screen. */
export function dropJobsKey(): void {
  forgetJobsKey();
  jobsLockListeners.forEach((listener) => listener());
}

export async function unlockJobs(): Promise<void> {
  const { key } = await request<{ key: string | null }>("POST", "/api/jobs/unlock");
  jobsKey = key;
}

async function jobs<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await request<T>(
      method,
      `/api/jobs${path}`,
      body,
      jobsKey ? { "X-Jobs-Key": jobsKey } : undefined,
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) dropJobsKey(); // locked again
    throw err;
  }
}

/** Counts only ("2 platforms to check"), so it needs no Touch ID. */
export const getJobsBadge = () => request<{ text: string | null }>("GET", "/api/jobs/badge");
export const getPlatforms = () => jobs<PlatformsView>("GET", "/platforms");
export const setPlatformStatus = (id: string, status: PlatformStatus) =>
  jobs<PlatformCard>("PUT", `/platforms/${id}/status`, { status });
export const checkPlatform = (id: string, outcome: "nothing" | "found") =>
  jobs<PlatformCard>("POST", `/platforms/${id}/check`, { outcome });
export const openPlatform = (id: string) =>
  jobs<{ platform: PlatformCard; check_id: number | null }>("POST", `/platforms/${id}/open`);
export const undoCheck = (checkId: number) =>
  jobs<PlatformCard>("POST", `/checks/${checkId}/undo`);
export const removeProject = (id: number) =>
  jobs<{ removed: boolean }>("POST", `/projects/${id}/remove`);
/** This week's counts for Mission Control: two numbers, so no Touch ID. */
export const getWeekCounts = () =>
  request<{ checked: number | null; counted: number | null }>("GET", "/api/jobs/week");
export const setPlatformProfile = (id: string, edit: ProfileEdit) =>
  jobs<PlatformCard>("PUT", `/platforms/${id}/profile`, edit);
export const getProjects = () => jobs<ProjectsView>("GET", "/projects");
export const addProject = (p: NewProject) => jobs<ProjectView>("POST", "/projects", p);
export const editProject = (id: number, edit: Partial<Omit<NewProject, "platform_id">>) =>
  jobs<ProjectView>("PUT", `/projects/${id}`, edit);
export const setProjectStatus = (id: number, status: ProjectStatus) =>
  jobs<ProjectView>("POST", `/projects/${id}/status`, { status });

// --- Flight School -------------------------------------------------------------------

// The Flight School key from Touch ID: memory only, like the Vault's.
let careerKey: string | null = null;
const careerLockListeners = new Set<() => void>();

/** Be told when the engine says Flight School is locked again. */
export function onCareerLocked(listener: () => void): () => void {
  careerLockListeners.add(listener);
  return () => careerLockListeners.delete(listener);
}

export const hasCareerKey = () => careerKey !== null;
const forgetCareerKey = () => {
  careerKey = null;
};

/** Forgets the key and brings back the lock on any open Flight School screen. */
export function dropCareerKey(): void {
  forgetCareerKey();
  careerLockListeners.forEach((listener) => listener());
}

export async function unlockCareer(): Promise<void> {
  const { key } = await request<{ key: string | null }>("POST", "/api/career/unlock");
  careerKey = key;
}

/** Every keyed Flight School call goes through here. */
export async function career<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await request<T>(
      method,
      `/api/career${path}`,
      body,
      careerKey ? { "X-Career-Key": careerKey } : undefined,
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) dropCareerKey(); // locked again
    throw err;
  }
}

/** "Log due" and competency counts only, so it needs no Touch ID. */
export const getCareerBadge = () =>
  request<{ text: string | null; ready: number | null; total: number }>("GET", "/api/career/badge");

/** An open recommendation. Its link is never sent to the page. */
export interface WebRec {
  id: number;
  kind: "task" | "course";
  title: string;
  provider: string; // "" when none was given
  free: boolean;
  price: string; // "" when none was given
  hours: number | null;
}

/** One orb of the skills web (flight_web.py). Never carries stored text. */
export type WebNode =
  | { id: string; kind: "overview" }
  | { id: string; kind: "hub"; category: number; name: string }
  | {
      id: string;
      kind: "competency";
      category: number;
      name: string; // the regulator's full sentence, shown only in its panel
      short: string; // a few words for the screen
      status: "ready" | "draft" | "none";
      next: boolean;
    }
  | {
      id: string;
      kind: "skill";
      category: number;
      name: string;
      level: number;
      grew: boolean; // in the latest finished log month; never true for a new skill
      new: boolean;
      evidence: number;
      fresh: number;
      supports: number;
      top_rec: WebRec | null;
    }
  | {
      id: string;
      kind: "evidence";
      evidence: "bullet" | "example" | "course" | "task";
      month: string | null; // "2026-10"; null for a recommendation, or an example with none
      fresh: boolean;
      anchor: string; // the skill's or competency's node id
    };

export interface WebLink {
  a: string;
  b: string;
  strength: number;
}

export interface WebGraph {
  latest_month: string | null; // the log month finished last
  nodes: WebNode[];
  links: WebLink[];
  next: { competency: string; name: string; short: string; rec: WebRec | null } | null;
  stats: { ready: number; total: number; grew: number; skills: number };
}

export interface CategoryCoverage {
  category: number;
  ready: number;
  total: number;
}

export interface CareerOverview {
  ready: number;
  total: number;
  skills: number;
  levels_this_year: number;
  months_logged: number;
  last_month: string | null;
  next_log_due: string; // "2026-12-01"; in the past means the log is due now
  study_minutes: number; // this calendar month
  resume_label: string | null;
  strongest: CategoryCoverage | null;
  thinnest: CategoryCoverage;
  experience: { months: number | null; target: number }; // null: no start date
}

export const getCareerWeb = () => career<WebGraph>("GET", "/web");
export const getCareerOverview = () => career<CareerOverview>("GET", "/overview");
/** An open recommendation becomes a to-do, once (409 after that). "mode" is the one the
 * page loaded it in: the engine refuses it in the other (also a 409). */
export const sendRecommendation = (id: number, mode: Mode) =>
  career<{ task_id: number }>("POST", `/recommendations/${id}/send`, { mode });

// The Monthly log (flight_log.py). Payload shapes are flight_proposals.py's.

export type ProposalKind =
  "bullet" | "example" | "new_skill" | "level_change" | "recommendation" | "resume_change";

export interface BulletPayload {
  text: string;
  skills: string[];
  competencies: string[];
}
export interface ExamplePayload {
  competency: string; // "1.4"
  situation: string;
  action: string;
  outcome: string;
}
export interface NewSkillPayload {
  name: string;
  category: number;
  level: number;
  related: string[];
  competencies: string[];
}
export interface LevelChangePayload {
  skill: string;
  to: number;
  evidence: string; // may be ""
}
export interface RecommendationPayload {
  skill: string;
  kind: "task" | "course";
  title: string;
  provider: string; // may be ""
  url: string | null;
  price: string; // may be ""
  free: boolean;
  hours?: number; // left out when not given
}
export interface ResumeChangePayload {
  section: string;
  action: "add" | "replace" | "remove";
  item: number | null; // null when adding
  text: string; // may be "" when removing
}

/** One proposal waiting for a decision. Its quote travels beside the payload. */
export type LogProposal = {
  id: number;
  category: number | null; // 1 to 7, for the colour
  source: string | null;
  quote_found: boolean | null; // null: no quote given
  /** A point the owner added himself: it has no quote. */
  own: boolean;
} & (
  | { kind: "bullet"; payload: BulletPayload }
  | { kind: "example"; payload: ExamplePayload; competency_short: string }
  | { kind: "new_skill"; payload: NewSkillPayload }
  | { kind: "level_change"; payload: LevelChangePayload; current_level: number | null }
  | { kind: "recommendation"; payload: RecommendationPayload }
  | {
      kind: "resume_change";
      payload: ResumeChangePayload;
      /** Replace and remove only: the item's text now; null if it isn't in the resume. */
      current_item_text?: string | null;
      /** Replace and remove only: the section it's really in; null if it isn't in the resume. */
      current_item_section?: string | null;
    }
);

export interface LogView {
  month: string; // "2026-10"
  status: "draft" | "proposed" | "done" | null; // null: nothing written yet
  draft: string;
  draft_max: number;
  limits: { situation: number; action: number; outcome: number };
  pending: LogProposal[]; // oldest first
  counts: Record<ProposalKind, { decided: number; total: number }>;
  decided: { accepted: number; edited: number; rejected: number };
  summary: {
    competencies_new: number;
    level_changes: { skill: string; from: number | null; to: number }[]; // null: new skill
    bullets: number;
    study_minutes: number;
    resume_label: string | null; // null: the resume didn't change
  } | null; // set once the month is done
  ai: "claude_code" | "local";
}

export const getCareerLog = () => career<LogView>("GET", "/log");
/** Add the owner's own point to the month under review: it joins the pending list. */
export const addOwnPoint = (month: string, text: string, mode: Mode) =>
  career<LogView>("POST", "/log/points", { month, text, mode });
/** "mode" is the one the write-up was loaded in: the engine refuses it in the other. */
export const saveCareerDraft = (month: string, text: string, mode: Mode) =>
  career<{ saved_at: string }>("PUT", "/log/draft", { month, text, mode });
/** An edit sends the whole payload (see editedPayload). "mode" is the one the card was
 * loaded in: the engine refuses it in the other. */
export const decideProposal = (
  id: number,
  action: "accept" | "edit" | "reject",
  mode: Mode,
  payload?: object,
) => career<LogView>("POST", `/log/proposals/${id}`, { action, payload: payload ?? null, mode });
/** Local model only. It takes minutes. */
export const analyseLog = () => career<LogView>("POST", "/log/analyse");

// Competencies (flight_competencies.py).

export type CompetencyStatus = "ready" | "draft" | "none";
export type ExampleStatus = "draft" | "ready";
export interface ExampleParts<T> {
  situation: T;
  action: T;
  outcome: T;
}

/** The 34 by category. No example text: that comes one example at a time. */
export interface CompetencyView {
  ready: number; // competencies with a ready example
  total: number;
  drafts: number; // competencies (not examples) in progress
  limits: ExampleParts<number>;
  /** The six months the per-category history covers, "2026-07" ... oldest first. */
  history_months: string[];
  categories: {
    category: number; // 1 to 7
    name: string;
    /** Competencies ready by the end of each of those months (an estimate). */
    history: number[];
    competencies: {
      id: string; // "1.4"
      short: string;
      status: CompetencyStatus;
      examples: {
        id: number;
        status: ExampleStatus;
        month: string | null; // "2026-10"
        lengths: ExampleParts<number>; // code points after trimming
      }[]; // oldest first
    }[];
  }[];
}

export interface ExampleView extends ExampleParts<string> {
  id: number;
  competency_id: string;
  short: string;
  official: string; // the competency's full wording
  status: ExampleStatus;
  month: string | null;
  updated_at: string;
  revision: string; // names this version of the text; a save sends it back
  limits: ExampleParts<number>;
}

export const getCompetencies = () => career<CompetencyView>("GET", "/competencies");
export const getExample = (id: number) => career<ExampleView>("GET", `/examples/${id}`);
/** "mode" is the one the example was loaded in: the engine refuses it in the other. */
export const saveExample = (
  id: number,
  body: ExampleParts<string> & { revision: string; mode: Mode },
) => career<ExampleView>("PUT", `/examples/${id}`, body);
export const setExampleStatus = (id: number, status: ExampleStatus, mode: Mode) =>
  career<{ status: ExampleStatus }>("POST", `/examples/${id}/status`, { status, mode });

// The Archive (flight_archive.py).

/** One finished log month's counts. No stored text but the resume's version label. */
export interface ArchiveMonthSummary {
  month: string; // "2026-10"
  ready: number; // competencies ready when the month was finished
  new: number; // of those, newly ready since the check before
  levels_up: number; // rises added up; new skills and falls not counted
  new_skills: number;
  bullets: number;
  examples: number;
  study_minutes: number;
  resume_label: string | null; // null: the resume didn't change
}

export interface ArchiveView {
  months: ArchiveMonthSummary[]; // oldest first
  latest: string | null; // the month finished last, not the highest
  experience: CareerOverview["experience"];
}

export interface ArchiveMonth extends ArchiveMonthSummary {
  bullet_texts: string[]; // oldest first
}

export const getArchive = () => career<ArchiveView>("GET", "/archive");
export const getArchiveMonth = (month: string) => career<ArchiveMonth>("GET", `/archive/${month}`);

export interface ResumeView {
  imported: boolean;
  label: string | null; // the newest version, e.g. "v3 Nov 2026"
  versions: number;
  // The header (name and contact details) comes as "Name and contact" and a count only.
  sections: {
    title: string;
    header: boolean;
    items: number;
    added: number;
    /** Each item with when and where it came from; empty for the header. */
    items_detail: {
      text: string;
      added_version: string | null; // null: not in any version yet
      added_month: string | null; // "2026-11"
      source: "imported" | "log";
    }[];
  }[];
  last_changed: string | null; // "2026-11-15"
  changed: { change: "add" | "replace" | "remove"; section: string; text: string }[];
  platforms_to_update: string[]; // names of platforms with another resume label
}

export const getResume = () => career<ResumeView>("GET", "/resume");

/** The Word download: the one answer that holds the name and contact details. */
export async function exportResume(
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string }> {
  let response: Response;
  try {
    response = await fetch("/api/career/resume/export", {
      headers: careerKey ? { "X-Career-Key": careerKey } : {},
      signal,
    });
  } catch {
    throw new ApiError(0, "The engine isn't reachable. Is the backend running?");
  }
  if (!response.ok) {
    const err = new ApiError(response.status, await errorMessage(response));
    if (response.status === 403) dropCareerKey(); // locked again
    throw err;
  }
  const named = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    throw new ApiError(0, "The download didn't finish.");
  }
  return { blob, filename: named?.[1] ?? "resume.docx" };
}

// Study (flight_study.py).

export interface StudyView {
  month_minutes: number; // this calendar month
  target_minutes: number; // a week's; 0 means no target
  weeks: { start: string; minutes: number }[]; // five Mondays, the current week last
  skills: { name: string; category: number }[];
  recommendations: {
    // open ones only, oldest first
    id: number;
    skill: string;
    category: number;
    kind: "task" | "course";
    title: string;
    free: boolean;
    price: string; // may be ""
    hours: number | null;
  }[];
}

export const getStudy = () => career<StudyView>("GET", "/study");
/** Logged for today. "mode" is the one the page is in: the engine refuses it in the other. */
export const logStudy = (minutes: 15 | 30 | 60, skill: string | null, mode: Mode) =>
  career<StudyView>("POST", "/study", { minutes, skill, mode });
export const setStudyTarget = (minutesPerWeek: number, mode: Mode) =>
  career<StudyView>("PUT", "/study/target", { minutes_per_week: minutesPerWeek, mode });
