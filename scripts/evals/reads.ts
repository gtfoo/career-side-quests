/**
 * Eval 1 — is the quick read (the default) honest, or just fast?
 *
 *   npm run eval:reads -- --allow-spend [--reference <spec>] [--limit N]
 *
 * The logic is src/lib/evals/paid.ts (evalReads), shared with the admin
 * page's "Eval 1" button. See evals/README.md for what the numbers mean.
 */
import { requireExplicitApproval } from "../../src/lib/spend";
import { evalReads } from "../../src/lib/evals/paid";
import { arg, loadKept, useEvalAnthropicKey, writeReport } from "./load";

requireExplicitApproval();
useEvalAnthropicKey();

evalReads(loadKept(), { reference: arg("reference"), limit: Number(arg("limit", "5")) })
  .then((r) => {
    console.log(r.report);
    console.log(`\nwritten to ${writeReport("reads", r.report)}`);
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
