import { expect, test } from "bun:test";
import { truncateCellText } from "../web/ui/components/workbook-text";

const measure = (text: string) => Array.from(text).length;

test("wrapped view text is measured on a single line and uses all three dots", () => {
  expect(truncateCellText("A\nB", 3, measure)).toBe("A B");
  expect(truncateCellText("aaaaaaaaaaaaaaaaaaa", 12, measure)).toBe("aaaaaaaaa...");
});

test("multiword text uses only complete words, including Vietnamese accents", () => {
  const text = "Ghé thăm vào thứ Bảy";
  expect(truncateCellText(text, measure("Ghé thăm vào thứ..."), measure)).toBe(
    "Ghé thăm vào thứ...",
  );
  expect(truncateCellText(text, measure("Ghé thăm vào th..."), measure)).toBe("Ghé thăm vào...");
  expect(truncateCellText("thứ Bảy", 5, measure)).toBe("...");
});

test("single tokens preserve the whole grapheme and use the measured width", () => {
  const accented = "a\u0306\u0301";
  expect(truncateCellText(accented.repeat(8), 7, measure)).toBe(`${accented}...`);
  const uneven = (text: string) => [...text].reduce((sum, unit) => sum + (unit === "W" ? 3 : 1), 0);
  expect(truncateCellText("WWiiiiiiii", 10, uneven)).toBe("WWi...");
});
