"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Starts a paid eval. The click is the approval, so the cost is stated on the button. */
export function RunButton({
  kind,
  target,
  label,
  cost,
  repeatChoice,
}: {
  kind: string;
  target?: string;
  label: string;
  cost: string;
  repeatChoice?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [repeat, setRepeat] = useState(3);
  async function run() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, target, repeat }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) setErr(data?.message ?? "Could not start.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className="border border-[var(--color-ink)] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider hover:bg-[var(--color-ink)]/5 disabled:opacity-40"
        >
          {busy ? "Starting…" : label}
        </button>
        {repeatChoice && (
          <select
            value={repeat}
            onChange={(e) => setRepeat(Number(e.target.value))}
            className="border border-[var(--color-rule)] bg-transparent px-1 py-1 font-mono text-[10px]"
            aria-label="Times to run each test"
          >
            {[1, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        )}
      </div>
      <span className="text-[11px] text-[var(--color-faint)]">{cost}</span>
      {err && <span className="text-[11px] text-[var(--color-block)]">{err}</span>}
    </div>
  );
}

/** Re-renders the page every few seconds while an eval is running. */
export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [active, router]);
  return null;
}
