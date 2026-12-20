import { currentUser } from "@/auth";
import { keepsDataFor, listKept } from "@/lib/store/kept";
import { indexKept, type Kept } from "./types";

/** The signed-in owner (an account on the KEEP_DATA_FOR allowlist), or null. */
export async function owner(): Promise<{ id: string; email: string } | null> {
  const user = await currentUser();
  return user && keepsDataFor(user.email) ? user : null;
}

export function keptFor(userId: string): Kept {
  return indexKept(listKept(userId));
}
