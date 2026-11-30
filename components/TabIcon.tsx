"use client";
import { createContext, useContext } from "react";

/** The open tab's icon, provided by Dashboard so each tab's header can show it. */
export const TabIconContext = createContext<string | undefined>(undefined);

// Pops in when a tab opens: Dashboard mounts only the active tab, so the
// animation replays on every switch (see .al-tab-icon in globals.css).
export default function TabIcon({ size = 48 }: { size?: number }) {
  const src = useContext(TabIconContext);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- matches the sidebar icons; next/image adds nothing at this size
    <img src={src} alt="" className="al-tab-icon" style={{ width: size, height: size }} />
  );
}

/** Icon + title for tabs whose content has no heading of its own. */
export function TabHeading({ title }: { title: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 28 }}>
      <TabIcon size={56} />
      <h1 style={{ font: "700 28px/1.15 var(--font-sans)", color: "var(--al-navy)", letterSpacing: "-0.02em", margin: 0 }}>
        {title}
      </h1>
    </div>
  );
}
