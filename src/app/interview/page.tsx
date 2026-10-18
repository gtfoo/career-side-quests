import Link from "next/link";
import { connection } from "next/server";
import { PRODUCT } from "@/config/product";
import { currentUser } from "@/auth";
import { keepsDataFor } from "@/lib/store/kept";
import { AccountLink } from "../AccountLink";
import { InterviewRoom } from "./InterviewRoom";

export default async function InterviewPage() {
  // Per request, so "signed in" is not frozen at its build-time value.
  await connection();
  const user = await currentUser();
  const signedIn = Boolean(user);
  // Owner mode keeps the transcript, so the page must not say it doesn't.
  const keeping = keepsDataFor(user?.email);
  return (
    <main className="mx-auto max-w-[1200px] px-6 pb-24">
      <header className="flex items-center justify-between gap-4 py-5">
        <Link href="/" className="font-mono text-xs font-semibold uppercase tracking-[0.28em]">
          {PRODUCT.name}
        </Link>
        <span className="flex items-center gap-5">
          <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
            Mock interview
          </span>
          <AccountLink next="/interview" />
        </span>
      </header>
      <InterviewRoom signedIn={signedIn} keeping={keeping} />
    </main>
  );
}
