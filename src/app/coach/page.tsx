import Link from "next/link";
import { PRODUCT } from "@/config/product";
import { connection } from "next/server";
import { currentUser } from "@/auth";
import { AccountLink } from "../AccountLink";
import { CoachRoom } from "./CoachRoom";

export default async function CoachPage() {
  // Without this the page is prerendered and "signed in" is frozen at its
  // build-time value — false — so a signed-in user would be told to sign in.
  await connection();
  const signedIn = Boolean(await currentUser());
  return (
    <main className="mx-auto max-w-[1200px] px-6 pb-24">
      <header className="flex items-center justify-between gap-4 py-5">
        <Link href="/" className="font-mono text-xs font-semibold uppercase tracking-[0.28em]">
          {PRODUCT.name}
        </Link>
        <span className="flex items-center gap-5">
          <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
            Voice coach
          </span>
          <AccountLink next="/coach" />
        </span>
      </header>
      <CoachRoom signedIn={signedIn} />
    </main>
  );
}
