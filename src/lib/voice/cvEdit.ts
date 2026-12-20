/**
 * Live CV edits proposed by the coach, checked and applied in the browser.
 *
 * The coach is an LLM, so nothing it proposes is trusted. Before an edit is
 * shown, plain code checks two things:
 *
 *  1. The line it rewrites is really in the CV. The quote has to be found in
 *     the CV text — tolerant of the cosmetic drift a PDF introduces (wrapped
 *     lines, smart quotes, dashes, case), and of nothing else.
 *  2. It invents no numbers. A digit in the new line must already appear in
 *     the line it replaces, or in what the user said aloud; any other figure
 *     has to be a {{placeholder}} for the user to fill in. Owner's rules: a
 *     number the user wrote is not invented (2026-10-13), and neither is one
 *     they said (2026-10-16).
 *
 * An edit that fails is never shown. The coach is told why, so it can fix it.
 */

export type CvEdit = {
  id: string;
  /** The span in the CV being replaced, as the coach quoted it. */
  original: string;
  proposed: string;
  requirementId?: string;
  status: "proposed" | "accepted" | "rejected";
};

export type Located = { start: number; end: number };

/** Characters that differ between a PDF's text and a model's copy of it. */
function fold(ch: string): string {
  if (/[‘’ʼ`]/.test(ch)) return "'";
  if (/[“”]/.test(ch)) return '"';
  if (/[‐-―−]/.test(ch)) return "-";
  if (/[•▪●·◦]/.test(ch)) return " ";
  return ch.toLowerCase();
}

/**
 * Normalise text while remembering, for every normalised character, which
 * character of the original it came from. That map is what lets a match found
 * in forgiving, normalised space be shown on the user's real, unnormalised CV.
 */
function normaliseWithMap(text: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  let pendingSpace = false;
  for (let i = 0; i < text.length; i++) {
    const c = fold(text[i]!);
    if (/\s/.test(c)) {
      pendingSpace = norm.length > 0;
      continue;
    }
    if (pendingSpace) {
      norm += " ";
      map.push(i);
      pendingSpace = false;
    }
    norm += c;
    map.push(i);
  }
  return { norm, map };
}

/** Where `quote` sits in `text`, in `text`'s own coordinates, or null. */
export function locate(text: string, quote: string): Located | null {
  const q = normaliseWithMap(quote).norm;
  if (q.length < 8) return null; // too short to mean anything
  const { norm, map } = normaliseWithMap(text);
  const at = norm.indexOf(q);
  if (at === -1) return null;
  return { start: map[at]!, end: map[at + q.length - 1]! + 1 };
}

/** Number-like tokens outside {{placeholders}}: 12, 4.5, 30%, 1,200, 2024. */
function numbers(text: string): string[] {
  return (
    text.replace(/\{\{[^}]*\}\}/g, " ").match(/\d(?:[\d.,]*\d)?%?/g) ?? []
  ).map((n) => n.replace(/%$/, ""));
}

const UNITS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/**
 * Numbers in speech. The recogniser writes most figures as digits ("80, 90%")
 * but small ones as words ("over four years"), so both are read: digits as in
 * numbers(), and spelled-out numbers below a thousand ("twenty five", "two
 * hundred"). Larger spoken figures are not parsed, so an edit using one is
 * refused and falls back to a placeholder — the safe direction.
 */
export function spokenNumbers(text: string): string[] {
  const out = numbers(text);
  const words = text.toLowerCase().replace(/-/g, " ").match(/[a-z]+/g) ?? [];
  let n: number | null = null;
  const flush = () => {
    if (n !== null) out.push(String(n));
    n = null;
  };
  for (const w of words) {
    const unit = UNITS.indexOf(w);
    const ten = TENS.indexOf(w);
    if (unit >= 0) {
      // "twenty" + "five" combine; "five" after "five" is a new number.
      if (n !== null && n % 100 >= 20 && n % 10 === 0) n += unit;
      else if (n !== null && n % 100 === 0 && n > 0) n += unit;
      else { flush(); n = unit; }
    } else if (ten >= 2) {
      if (n !== null && n % 100 === 0 && n > 0) n += ten * 10;
      else { flush(); n = ten * 10; }
    } else if (w === "hundred" && (n === null || n < 10)) {
      n = (n ?? 1) * 100;
    } else if (w === "and" && n !== null && n % 100 === 0 && n > 0) {
      continue; // "two hundred and five"
    } else {
      flush();
    }
  }
  flush();
  return out;
}

/**
 * `said` is what the user said aloud — this call's user turns, plus the
 * interview in a review. Owner's rule, 2026-10-16: a figure the user said is
 * theirs, like one they wrote, so it may go on the CV. The coach's own speech
 * is never in `said`, so it cannot license a number by saying it first.
 */
export function checkEdit(
  cv: string,
  original: string,
  proposed: string,
  said = "",
): { ok: true } | { ok: false; reason: string } {
  const o = original.trim();
  const p = proposed.trim();
  if (!o || !p) return { ok: false, reason: "Both the original line and the new line are needed." };
  if (p.length > 500) return { ok: false, reason: "The new line is too long for one CV line. Keep it to a sentence or two." };
  if (!locate(cv, o)) {
    return {
      ok: false,
      reason: "The original line was not found in the CV. Quote the existing line exactly as it is written.",
    };
  }
  if (o.replace(/\s+/g, " ").toLowerCase() === p.replace(/\s+/g, " ").toLowerCase()) {
    return { ok: false, reason: "The new line is the same as the original." };
  }
  const allowed = new Set([...numbers(o), ...spokenNumbers(said)]);
  const invented = numbers(p).filter((n) => !allowed.has(n));
  if (invented.length) {
    return {
      ok: false,
      reason: `The new line adds numbers that are neither in that CV line nor in anything the user said (${[...new Set(invented)].join(", ")}). Use a {{placeholder}} for any figure the user has not given.`,
    };
  }
  return { ok: true };
}

/**
 * The CV with every accepted edit applied. Edits are applied from the end of
 * the text backwards so earlier positions stay valid; an edit whose original
 * can no longer be found (an earlier edit already rewrote it) is skipped
 * rather than guessed at.
 */
export function applyEdits(cv: string, edits: CvEdit[]): string {
  const spots = edits
    .filter((e) => e.status === "accepted")
    .map((e) => ({ e, at: locate(cv, e.original) }))
    .filter((x): x is { e: CvEdit; at: Located } => x.at !== null)
    .sort((a, b) => b.at.start - a.at.start);
  let out = cv;
  let floor = Infinity;
  for (const { e, at } of spots) {
    if (at.end > floor) continue; // overlaps an edit already applied
    out = out.slice(0, at.start) + e.proposed.trim() + out.slice(at.end);
    floor = at.start;
  }
  return out;
}

/**
 * The CV text a read was scored against, minus the "### source: x" headers the
 * quick read adds and minus the user's own notes — the CV view is the CV.
 */
export function cvOnly(candidateText: string): string {
  const withoutNotes = candidateText.split(/^### source: notes$/m)[0]!;
  return withoutNotes
    .replace(/^### source: .*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A light markdown rendering: bullets as list items, short caps lines as headings. */
export function toMarkdown(cv: string): string {
  return cv
    .split("\n")
    .map((raw) => {
      const line = raw.trim();
      if (!line) return "";
      const bullet = /^[•▪●·◦*-]\s*(.*)$/.exec(line);
      if (bullet) return `- ${bullet[1]}`;
      if (line.length <= 40 && line === line.toUpperCase() && /[A-Z]/.test(line)) {
        return `## ${line.charAt(0)}${line.slice(1).toLowerCase()}`;
      }
      return line;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}
