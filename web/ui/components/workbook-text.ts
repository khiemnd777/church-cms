const suffix = "...";
const graphemes = new Intl.Segmenter("vi", { granularity: "grapheme" });

export function workbookTextLine(value: string) {
  return value.replace(/\s+/gu, " ").trim();
}

/** Select a prefix using the width of the rendered text, including all three dots. */
export function truncateCellText(
  value: string,
  widthPx: number,
  measureText: (text: string) => number,
): string {
  const text = workbookTextLine(value);
  if (measureText(text) <= widthPx) return text;

  const ends = text.includes(" ")
    ? Array.from(text.matchAll(/\S+/gu), (match) => match.index + match[0].length)
    : Array.from(graphemes.segment(text), ({ index, segment }) => index + segment.length);
  let low = 0;
  let high = ends.length - 1;
  let end = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = ends[middle] ?? 0;
    if (measureText(text.slice(0, candidate) + suffix) <= widthPx) {
      end = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return text.slice(0, end) + suffix;
}
