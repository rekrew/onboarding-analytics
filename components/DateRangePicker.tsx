"use client";
import { useState, useRef, useEffect } from "react";

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;
  label: string;
}

const MIN_DATE = "2018-01-01"; // first Onboarding 2 trial is Feb 2018

function today() {
  return new Date().toISOString().split("T")[0];
}

function monthStart(offsetMonths = 0) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - offsetMonths);
  return d.toISOString().split("T")[0];
}

function monthEnd(offsetMonths = 0) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - offsetMonths + 1);
  d.setDate(0);
  const end = d.toISOString().split("T")[0];
  return end > today() ? today() : end;
}

function yearStart() {
  return `${new Date().getFullYear()}-01-01`;
}

const PRESETS: { label: string; start: () => string; end: () => string }[] = [
  { label: "This Month", start: () => monthStart(0), end: () => today() },
  { label: "Last Month", start: () => monthStart(1), end: () => monthEnd(1) },
  { label: "Last 3 Months", start: () => monthStart(2), end: () => today() },
  { label: "Last 6 Months", start: () => monthStart(5), end: () => today() },
  { label: "YTD", start: () => yearStart(), end: () => today() },
  { label: "All Time", start: () => MIN_DATE, end: () => today() },
];

interface Props {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

export function getDefaultRange(): DateRange {
  return { startDate: monthStart(0), endDate: today(), label: "This Month" };
}

export default function DateRangePicker({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [customStart, setCustomStart] = useState(value.startDate);
  const [customEnd, setCustomEnd] = useState(value.endDate);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  function applyCustom() {
    if (customStart && customEnd && customStart <= customEnd) {
      onChange({ startDate: customStart, endDate: customEnd, label: `${customStart} → ${customEnd}` });
      setOpen(false);
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 border border-gray-200 rounded-lg px-3 py-1.5 text-sm bg-white shadow-sm hover:bg-gray-50 transition-colors" style={{ font: "600 13px var(--font-sans)", color: "var(--al-navy)" }}
      >
        <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <span className="font-medium">{value.label}</span>
        <span className="text-gray-400 text-xs">{value.startDate} → {value.endDate}</span>
        <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-10 z-50 bg-white border border-gray-200 rounded-xl shadow-xl p-4 w-72">
          {/* Presets */}
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Quick Select</p>
          <div className="grid grid-cols-2 gap-1.5 mb-4">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => {
                  onChange({ startDate: p.start(), endDate: p.end(), label: p.label });
                  setOpen(false);
                }}
                className="text-sm px-3 py-1.5 rounded-lg transition-colors text-left"
                style={value.label === p.label
                  ? { background: "var(--al-navy)", color: "#fff", font: "600 13px var(--font-sans)" }
                  : { background: "#F7F5F5", color: "var(--al-darkgrey)", font: "500 13px var(--font-sans)" }
                }
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Custom range */}
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Custom Range</p>
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <label className="text-xs text-gray-500 w-8">From</label>
              <input
                type="date"
                min={MIN_DATE}
                max={today()}
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none" style={{ color: "var(--al-navy)", font: "500 13px var(--font-sans)" }}
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-gray-500 w-8">To</label>
              <input
                type="date"
                min={MIN_DATE}
                max={today()}
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none" style={{ color: "var(--al-navy)", font: "500 13px var(--font-sans)" }}
              />
            </div>
            <button
              onClick={applyCustom}
              className="mt-1 text-white text-sm font-medium px-4 py-1.5 rounded-lg transition-colors" style={{ background: "var(--al-navy)", font: "600 13px var(--font-sans)", cursor: "pointer", border: 0 }}
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
