"use client";
import { useState } from "react";
import OnboardingTrials from "@/components/OnboardingTrials";
import TrialAttribution from "@/components/TrialAttribution";
import SalesmenPerformance from "@/components/SalesmenPerformance";
import SalesTimeline from "@/components/SalesTimeline";
import LinkingRules from "@/components/LinkingRules";
import ClosedVsOpened from "@/components/ClosedVsOpened";
import SalesActivity from "@/components/SalesActivity";
import ReturningCustomers from "@/components/ReturningCustomers";
import UserMenu from "@/components/UserMenu";
import type { Tab } from "@/lib/tabs";
import { TabIconContext } from "@/components/TabIcon";

type Props = { tabs: Tab[]; email: string; isAdmin: boolean };

// `tabs` is already filtered to what this user may see (see app/page.tsx).
export default function Dashboard({ tabs, email, isAdmin }: Props) {
  const [tab, setTab] = useState(() => tabs[0]?.id ?? "");
  const [navOpen, setNavOpen] = useState(false);

  function pick(id: string) {
    setTab(id);
    setNavOpen(false);
  }

  return (
    <div className="al-shell">
      <button
        className="al-nav-toggle"
        onClick={() => setNavOpen((v) => !v)}
        aria-expanded={navOpen}
        aria-controls="al-sidebar"
      >
        <span aria-hidden="true" style={{ font: "700 14px/1 var(--font-sans)" }}>☰</span>
        Menu
      </button>

      {navOpen && <button className="al-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}

      <aside id="al-sidebar" className={`al-sidebar${navOpen ? " is-open" : ""}`}>
        <div style={{ padding: "22px 20px 18px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/al-emblem.png"
              alt="Answering Legal"
              style={{ height: 38, width: 38, display: "block", borderRadius: "50%", background: "#fff", flexShrink: 0 }}
            />
            <div style={{ lineHeight: 1.3, minWidth: 0 }}>
              <div style={{ font: "700 14px/1.2 var(--font-sans)", color: "#fff", letterSpacing: "-0.005em" }}>
                Onboarding Dashboard
              </div>
              <div style={{ font: "500 10.5px/1.4 var(--font-sans)", color: "#B8C0D6", letterSpacing: "0.02em", marginTop: 2 }}>
                Answering Legal
              </div>
            </div>
          </div>
        </div>

        <nav style={{ display: "flex", flexDirection: "column", gap: 2, padding: "4px 12px 20px" }}>
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => pick(t.id)}
                aria-current={active ? "page" : undefined}
                style={{
                  display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left",
                  background: active ? "rgba(60,206,215,0.14)" : "transparent",
                  color: active ? "#fff" : "#B8C0D6",
                  border: 0,
                  borderLeft: active ? "3px solid var(--al-teal)" : "3px solid transparent",
                  borderRadius: 7, padding: "10px 11px",
                  font: "600 13px var(--font-sans)", cursor: "pointer",
                  transition: "background 120ms ease-out, color 120ms ease-out",
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: 2, transform: "rotate(45deg)", flexShrink: 0, background: active ? "var(--al-teal)" : "rgba(255,255,255,0.25)" }} />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.label}</span>
              </button>
            );
          })}
        </nav>

        <div style={{ marginTop: "auto", flexShrink: 0 }}>
          <UserMenu email={email} isAdmin={isAdmin} />
        </div>
        <div style={{ padding: "14px 20px 18px", font: "500 10px/1.5 var(--font-sans)", color: "#7C86A4", letterSpacing: "0.02em", flexShrink: 0 }}>
          HubSpot · Onboarding 2
        </div>
      </aside>

      <main className="al-main">
        <TabIconContext.Provider value={tabs.find((t) => t.id === tab)?.icon}>
          <div style={{ maxWidth: 1320, margin: "0 auto", padding: "0 32px" }}>
            {tabs.length === 0 && (
              <div style={{ padding: "80px 0", textAlign: "center", font: "500 15px/1.5 var(--font-sans)", color: "#64748b" }}>
                You don&apos;t have access to any tabs yet. Ask an admin to grant you some.
              </div>
            )}
            {tab === "onboarding-trials" && <OnboardingTrials />}
            {tab === "trial-attribution" && <TrialAttribution />}
            {tab === "salesmen"          && <SalesmenPerformance />}
            {tab === "sales-timeline"    && <SalesTimeline />}
            {tab === "closed-vs-opened"  && <ClosedVsOpened />}
            {tab === "returning-customers" && <ReturningCustomers />}
            {tab === "sales-activity"    && <SalesActivity />}
            {tab === "linking-rules"     && <LinkingRules />}
          </div>
        </TabIconContext.Provider>
      </main>
    </div>
  );
}
