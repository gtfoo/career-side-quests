import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentUser, passkeysConfigured, reportUserCounts, signOut } from "@/auth";
import { PRODUCT } from "@/config/product";
import { listReads, deleteAllReads, deleteAccount } from "@/lib/store/db";
import { listPasskeys } from "@/lib/store/passkeys";
import { countKept, deleteKept, keepsDataFor } from "@/lib/store/kept";
import { OWNER_RETENTION_DAYS } from "@/lib/voice/ownerAgent";
import { Passkeys } from "./Passkeys";

/**
 * Your account.
 *
 * This route already existed as a promise: every `signIn` on the sign-in page
 * redirects here, and nothing was at the other end — so a successful sign-in,
 * magic link included, landed on a 404. That is what this page fixes first.
 *
 * It is also the only place a passkey may be REGISTERED, because registering
 * requires a session. The sign-in page can authenticate a passkey that already
 * exists; it must never be able to mint an account from one.
 *
 * What lives here is what the sign-in page promises: the email we hold, the
 * reads you chose to save, and a way to delete either. A page that claims
 * "delete at any time" without offering it is a worse lie than not claiming it.
 */
export default async function DataPage() {
  // Per request, never prerendered. The droplet builds without its env (it
  // arrives from systemd at run time), so at build `currentUser()` returns null
  // without reading the request, and Next froze this page as "redirect to
  // /signin" for a year — while /signin, which is per request, saw the session
  // and redirected back. Every signed-in visitor looped; live since August.
  await connection();
  const user = await currentUser();
  if (!user) redirect("/signin");

  const reads = listReads(user.id);
  const passkeys = passkeysConfigured() ? listPasskeys(user.id) : [];
  const kept = keepsDataFor(user.email) ? countKept(user.id) : null;

  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-8 px-6 py-16">
      <header className="flex flex-col gap-1">
        <Link
          href="/"
          className="font-mono text-[10px] uppercase tracking-[0.28em] text-[var(--color-faint)] hover:text-[var(--color-ink)]"
        >
          {PRODUCT.name}
        </Link>
        <h1 className="mt-3 font-serif text-3xl font-semibold">Your account</h1>
        <p className="font-mono text-xs text-[var(--color-muted)]">{user.email}</p>
      </header>

      {passkeysConfigured() ? (
        <Passkeys rows={passkeys} />
      ) : (
        <section className="border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
          <h2 className="font-serif text-xl font-semibold">Passkeys</h2>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            Not enabled on this server. Sign-in links still work everywhere.
          </p>
        </section>
      )}

      <section className="border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
        <h2 className="font-serif text-xl font-semibold">Saved reads</h2>
        <p className="mt-1 max-w-[60ch] text-sm text-[var(--color-muted)]">
          {reads.length === 0
            ? "None saved to your account. Reads stay in this browser unless you save them."
            : `${reads.length} saved. They expire on their own after 180 days.`}
        </p>

        {reads.length > 0 && (
          <>
            <ul className="mt-4 flex flex-col border-y border-[var(--color-rule)]">
              {reads.slice(0, 8).map((r) => (
                <li
                  key={r.id}
                  className="flex items-baseline justify-between gap-4 border-b border-[var(--color-rule)]/60 py-2.5 last:border-b-0"
                >
                  <span className="text-sm">{r.title}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--color-faint)]">
                    {r.created_at.slice(0, 10)}
                  </span>
                </li>
              ))}
            </ul>
            <form
              action={async () => {
                "use server";
                const u = await currentUser();
                // Re-read the session inside the action. The id in the closure
                // was captured at render and must not be what authorises a
                // delete.
                if (u) deleteAllReads(u.id);
                redirect("/data");
              }}
            >
              <button
                type="submit"
                className="mt-4 border border-[var(--color-rule)] px-4 py-2 font-mono text-[10px] uppercase tracking-wider hover:border-[var(--color-block)] hover:text-[var(--color-block)]"
              >
                Delete every saved read
              </button>
            </form>
          </>
        )}
      </section>

      {kept && (
        <section className="border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
          <h2 className="font-serif text-xl font-semibold">Kept on the server (owner mode)</h2>
          <p className="mt-1 max-w-[60ch] text-sm text-[var(--color-muted)]">
            This account is on the owner allowlist, so reads (with the CV and
            posting text), interviews, debriefs and call transcripts are kept
            here for evaluation: {kept.read} reads, {kept.interview} interviews,{" "}
            {kept.debrief} debriefs, {kept.call} calls, {kept.label} sets of your own scores.
            Your calls also run on agents ElevenLabs keeps for{" "}
            {OWNER_RETENTION_DAYS} days to evaluate them; deleting here does not
            delete their copy, which expires on its own.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a
              href="/api/keep?export=1"
              className="border border-[var(--color-ink)] px-4 py-2 font-mono text-[10px] uppercase tracking-wider hover:bg-[var(--color-ink)]/5"
            >
              Download everything (JSON)
            </a>
            <form
              action={async () => {
                "use server";
                const u = await currentUser();
                if (u && keepsDataFor(u.email)) deleteKept(u.id);
                redirect("/data");
              }}
            >
              <button
                type="submit"
                className="border border-[var(--color-rule)] px-4 py-2 font-mono text-[10px] uppercase tracking-wider hover:border-[var(--color-block)] hover:text-[var(--color-block)]"
              >
                Delete everything kept
              </button>
            </form>
          </div>
        </section>
      )}

      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/" });
        }}
      >
        <button
          type="submit"
          className="border border-[var(--color-rule)] px-4 py-2 font-mono text-[10px] uppercase tracking-wider hover:border-[var(--color-ink)]"
        >
          Sign out
        </button>
      </form>

      {/* Last on the page, and behind a confirmation the SERVER checks: the
          checkbox's `required` is a convenience, not the guard, because a form
          can be posted without the browser enforcing it. */}
      <section className="border border-[var(--color-block)]/50 bg-[var(--color-surface)] p-5">
        <h2 className="font-serif text-xl font-semibold">Delete your account</h2>
        <p className="mt-1 max-w-[60ch] text-sm text-[var(--color-muted)]">
          Removes your account and everything this server holds for it: your
          email address, saved reads, passkeys
          {kept ? ", and everything kept in owner mode" : ""}. This cannot be
          undone. Anything in this browser was never on the server and is not
          touched — clear it from the read screen.
          {kept
            ? ` ElevenLabs' copies of your owner-mode calls are outside this app and expire on their own after ${OWNER_RETENTION_DAYS} days.`
            : ""}
        </p>
        <form
          className="mt-4 flex flex-col items-start gap-3"
          action={async (form: FormData) => {
            "use server";
            const u = await currentUser();
            // Re-read the session inside the action: the user in the closure
            // was captured at render and must not be what authorises this.
            if (!u || form.get("confirm") !== "yes") redirect("/data");
            deleteAccount(u.id);
            reportUserCounts();
            await signOut({ redirectTo: "/" });
          }}
        >
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="confirm" value="yes" required />
            I understand this deletes my account for good.
          </label>
          <button
            type="submit"
            className="border border-[var(--color-block)] px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--color-block)] hover:bg-[var(--color-block)]/10"
          >
            Delete my account
          </button>
        </form>
      </section>
    </main>
  );
}
