// The Vault's Side work app (in the kit): log work, see when pay should land, record what
// arrived, and keep an eye on the tax set-aside.
//
// In Personal mode it starts locked: Touch ID once per app session (the key
// lives in memory only, see api.ts). Any "locked" answer brings the lock back.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  archiveEntry,
  getSideWork,
  refreshRates,
  type SideWorkGroup,
  type SideWorkView,
} from "../api";
import { Chip, GlassPanel, Hero, Skeleton, Tile } from "../ui/Kit";
import { CountNumber } from "../ui/KitMotion";
import { formatMonth } from "./income";
import {
  formatCad,
  formatDay,
  formatDifference,
  formatMoney,
  formatTime,
  formatWindow,
  receivedShare,
  statusLabel,
  statusTone,
} from "./sideWork";
import {
  KEY,
  LogForm,
  ManualRate,
  PaymentForm,
  PaymentNote,
} from "./SideWorkForms";
import { errorText, todayIso, VaultGate } from "./VaultGate";
import "./sideWorkPage.css";

export function SideWorkPanel() {
  return (
    <VaultGate>
      <SideWork />
    </VaultGate>
  );
}

function SideWork() {
  const client = useQueryClient();
  const [ratesOk, setRatesOk] = useState(true);

  // Fetch any missing exchange rates first, then show the screen.
  useEffect(() => {
    refreshRates()
      .then((r) => setRatesOk(r.ok))
      .catch(() => setRatesOk(false))
      .finally(() => client.invalidateQueries({ queryKey: KEY }));
  }, [client]);

  const view = useQuery({ queryKey: KEY, queryFn: getSideWork, retry: false });

  if (view.status === "pending") return <Skeleton lines={6} />;
  if (view.status === "error") return <p className="sw-note">{errorText(view.error)}</p>;
  const v = view.data;

  return (
    <div className="sw sidework">
      <TopRow v={v} ratesOk={ratesOk} />
      <LogForm v={v} />
      <section aria-labelledby="sw-pay-title">
        <h3 id="sw-pay-title" className="sidework__h">
          Pay
        </h3>
        {v.groups.length === 0 ? (
          <Chip>Nothing logged</Chip>
        ) : (
          <ul className="sidework__groups">
            {v.groups.map((g) => (
              <Group key={groupKey(g)} g={g} />
            ))}
          </ul>
        )}
      </section>
      <Bonuses v={v} />
    </div>
  );
}

function groupKey(g: SideWorkGroup): string {
  return `${g.company ?? "-"}|${g.period?.[0] ?? g.entries[0]?.id}|${g.payment?.id ?? "unpaid"}`;
}

// --- Top row ------------------------------------------------------------------------------

function TopRow({ v, ratesOk }: { v: SideWorkView; ratesOk: boolean }) {
  const s = v.summary;
  const share = receivedShare(s.month_received_cad_cents, s.still_expected_cad_cents);
  return (
    <section className="sidework__top" aria-label="Side work summary">
      <div className="sidework__hero">
        <Hero
          title="Side work"
          date={formatMonth(todayIso().slice(0, 7))}
          summary={`Received ${formatCad(s.month_received_cad_cents)} · expected ${formatCad(s.still_expected_cad_cents)}`}
          progress={share ?? undefined}
          days={[]}
        />
        {(s.rates_pending || !ratesOk) && <ManualRate />}
      </div>
      <Tile
        label="Still expected"
        value={<CountNumber value={s.still_expected_cad_cents} format={formatCad} />}
      />
      <Tile
        label="Tax set-aside"
        value={<CountNumber value={s.set_aside_cad_cents} format={formatCad} />}
      >
        <span className="sidework__sub">{s.set_aside_percent}% of this year</span>
        {s.set_aside_is_placeholder && <Chip>placeholder</Chip>}
      </Tile>
    </section>
  );
}

// --- Pay groups ------------------------------------------------------------------------------

function Group({ g }: { g: SideWorkGroup }) {
  const client = useQueryClient();
  const [paying, setPaying] = useState(false);
  const archive = useMutation({
    mutationFn: archiveEntry,
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
  const title = g.company_name ?? "No company";
  const when = g.period ? `${formatDay(g.period[0])} – ${formatDay(g.period[1])}` : null;

  return (
    <li>
      <GlassPanel className={`sidework__group sidework__group--${g.status}`}>
        <header className="sidework__head">
          <strong>{title}</strong>
          {when && <span className="sidework__sub">{when}</span>}
          <Chip tone={statusTone(g.status)}>{statusLabel(g.status)}</Chip>
          {g.window && g.status !== "paid" && (
            <span className="sidework__sub">{formatWindow(g.window)}</span>
          )}
        </header>
        <ul className="sw-entries">
          {g.entries.map((e) => (
            <li key={e.id}>
              <span>{formatDay(e.worked_on)}</span>
              <span>
                {formatTime(e.hours)}
                {e.rate_cents !== null && ` × ${formatMoney(e.rate_cents, e.currency)}`}
              </span>
              {e.role && <span className="sw-dim">{e.role}</span>}
              <span className="sw-amount">
                {e.expected_cents !== null ? formatMoney(e.expected_cents, e.currency) : "—"}
              </span>
              {g.status !== "paid" && (
                <button
                  type="button"
                  className="sw-link"
                  onClick={() => archive.mutate(e.id)}
                  aria-label={`Archive the entry from ${formatDay(e.worked_on)}`}
                >
                  Archive
                </button>
              )}
            </li>
          ))}
        </ul>
        <footer className="sidework__foot">
          <span>
            Expected {formatCad(g.expected_cad_cents)}
            {g.expected_is_estimate && " (estimate)"}
            {g.expected_is_partial && " (some hours or rates missing)"}
          </span>
          {g.payment ? (
            <span>
              Received {formatMoney(g.payment.amount_cents, g.payment.currency)} on{" "}
              {formatDay(g.payment.received_on)} = {formatCad(g.payment.received_cad_cents)}
              {g.bonus_cad_cents ? ` · bonus ${formatCad(g.bonus_cad_cents)}` : ""}
              {g.difference_cad_cents !== null && (
                <strong className={g.difference_cad_cents < 0 ? "sw-short" : "sw-ok"}>
                  {" "}
                  · {formatDifference(g.difference_cad_cents)}
                </strong>
              )}
            </span>
          ) : (
            !paying && (
              <button type="button" onClick={() => setPaying(true)}>
                Record payment
              </button>
            )
          )}
        </footer>
        {g.payment && <PaymentNote payment={g.payment} />}
        {paying && !g.payment && (
          <PaymentForm
            kind="pay"
            company={g.company}
            entryIds={g.entries.map((e) => e.id)}
            currency={g.entries[0]?.currency ?? "USD"}
            onDone={() => setPaying(false)}
          />
        )}
      </GlassPanel>
    </li>
  );
}

// --- Bonuses -----------------------------------------------------------------------------

function Bonuses({ v }: { v: SideWorkView }) {
  const [adding, setAdding] = useState(false);
  const [company, setCompany] = useState(v.schedules[0]?.id ?? "");
  return (
    <GlassPanel className="sidework__bonus">
      <div className="sidework__h">
        <h3 id="sw-bonus-title">Bonuses and other income</h3>
        {!adding && (
          <button type="button" className="sidework__add" onClick={() => setAdding(true)}>
            Record bonus
          </button>
        )}
      </div>
      {v.bonuses.length + v.extras.length > 0 && (
        <ul className="sw-entries sw-entries--stacked">
          {[...v.bonuses, ...v.extras].map((b) => (
            <li key={b.id}>
              <span>{formatDay(b.received_on)}</span>
              <span>
                {v.schedules.find((s) => s.id === b.company)?.name ?? b.company ?? ""}
                {b.kind === "extra" && <span className="sw-dim"> · other income</span>}
              </span>
              <span className="sw-amount">
                {formatMoney(b.amount_cents, b.currency)} = {formatCad(b.received_cad_cents)}
              </span>
              <PaymentNote payment={b} />
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <>
          {v.schedules.length > 0 && (
            <label className="sw-inline">
              From
              <select value={company} onChange={(e) => setCompany(e.target.value)}>
                {v.schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <PaymentForm
            kind="bonus"
            company={company || null}
            entryIds={[]}
            currency="USD"
            onDone={() => setAdding(false)}
          />
        </>
      )}
    </GlassPanel>
  );
}
