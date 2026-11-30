// When each line of the Construct's record pane decodes (docs/theme-worlds/themes/matrix.md
// "Record pane": text enters with ScrambleText per line, synced to a typing sound). Pure: the
// experience hands in each line's length and gets back when it starts and how long it takes.
//
// Line by line: each starts a little after the one before it began, so they overlap like
// someone typing ahead; a line's decode grows with its length, within limits; and the whole
// record never takes longer than MAX_TOTAL, however long its description.

export const MAX_TOTAL = 2.6; // seconds
const MIN_LINE = 0.22, MAX_LINE = 0.85;

export type DecodePlan = { lines: { at: number; duration: number }[]; total: number; chars: number };

export function decodePlan(lengths: number[]): DecodePlan {
  const lines: { at: number; duration: number }[] = [];
  let at = 0, total = 0, chars = 0;
  for (const len of lengths) {
    const n = Math.max(0, len);
    chars += n;
    const duration = Math.min(MAX_LINE, Math.max(MIN_LINE, 0.18 + n * 0.0045));
    lines.push({ at, duration });
    total = Math.max(total, at + duration);
    at += Math.max(0.06, duration * 0.4);
  }
  if (total > MAX_TOTAL) {
    const k = MAX_TOTAL / total;
    for (const l of lines) { l.at *= k; l.duration *= k; }
    total = MAX_TOTAL;
  }
  return { lines, total, chars };
}
