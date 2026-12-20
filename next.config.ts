import type { NextConfig } from "next";
import { execSync } from "node:child_process";

/**
 * The commit being built, stamped onto every owner-mode record so an eval can
 * tell which version of the prompts and code produced it. The droplet builds
 * from a git checkout, so this resolves there; anywhere it cannot, "dev".
 */
function buildSha(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
}

const nextConfig: NextConfig = {
  env: { BUILD_SHA: buildSha() },
  // A stray package-lock.json further up the tree makes Turbopack infer the
  // wrong workspace root, which breaks file tracing into the standalone build.
  // process.cwd() is where next is invoked from, i.e. the project root. Do NOT
  // compute this from import.meta.url — this package is not "type": "module",
  // so the config loads as CJS and that resolves to the wrong path.
  turbopack: {
    root: process.cwd(),
  },
  // Emits a self-contained server bundle in .next/standalone, so the droplet
  // only needs Node — no npm install of the full dependency tree on the box.
  output: "standalone",
  // better-sqlite3 is a native (.node) addon — it must not be bundled, or the
  // build fails trying to parse the binary. Standalone output traces it in.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
