import Link from "next/link";
import { connection } from "next/server";
import { authConfigured, currentUser } from "@/auth";

/**
 * Sign in, or who you are. The voice features need an account and nothing
 * else on the page linked to /signin — the owner could not find it on the
 * live site.
 */
export async function AccountLink({ next = "/" }: { next?: string }) {
  // Per request, never prerendered: who is signed in is not known at build
  // time, and a build without auth env would bake the link out entirely.
  await connection();
  if (!authConfigured()) return null;
  const user = await currentUser();
  const cls =
    "font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-muted)] underline decoration-dotted underline-offset-4 hover:text-[var(--color-ink)]";
  return user ? (
    <Link href="/data" className={cls} title={user.email}>
      Signed in · your data
    </Link>
  ) : (
    <Link href={`/signin?next=${encodeURIComponent(next)}`} className={cls}>
      Sign in
    </Link>
  );
}
