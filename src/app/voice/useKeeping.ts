"use client";

import { useEffect, useState } from "react";

/**
 * Whether this account is in owner mode (KEEP_DATA_FOR), for copy that must
 * not claim "nothing is kept" to the one account whose data is. The server
 * decides; until it answers, the default is the general promise.
 */
export function useKeeping(): boolean {
  const [keeping, setKeeping] = useState(false);
  useEffect(() => {
    fetch("/api/keep")
      .then((r) => r.json())
      .then((d) => setKeeping(Boolean(d?.keeping)))
      .catch(() => {});
  }, []);
  return keeping;
}
