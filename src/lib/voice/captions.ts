/**
 * Turn what the call sends into a caption a person should read.
 *
 * Two kinds of noise reach the client: the expressive-mode audio tags the
 * agent writes for the voice engine ("[warm]", "[serious]") — direction for
 * how to SAY a line, never meant to be read — and placeholder user turns of
 * "..." for silence, which is not something the user said. Returns null when
 * nothing worth showing is left.
 */
export function cleanCaption(text: string): string | null {
  const out = text
    .replace(/\[[a-z][a-z' -]{0,30}\]/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .trim();
  if (!out || /^[.…\s]+$/.test(out)) return null;
  return out;
}
