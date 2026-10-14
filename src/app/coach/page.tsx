import Link from "next/link";
import { PRODUCT } from "@/config/product";
import { CoachRoom } from "./CoachRoom";

export default function CoachPage() {
  return (
    <main className="mx-auto max-w-[1200px] px-6 pb-24">
      <header className="flex items-center justify-between gap-4 py-5">
        <Link href="/" className="font-mono text-xs font-semibold uppercase tracking-[0.28em]">
          {PRODUCT.name}
        </Link>
        <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
          Voice coach
        </span>
      </header>
      <CoachRoom />
    </main>
  );
}
