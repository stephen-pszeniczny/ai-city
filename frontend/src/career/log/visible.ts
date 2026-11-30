// Cards show model-written text, and approvals happen on them, so characters that can't
// be seen (or that reorder text) show as codes, the same set the helper escapes
// (src/aicity/flight_context.py). Tabs, new lines and emoji's U+FE0F are kept.

const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}͏ᅟᅠㅤﾠ\u{e0000}-\u{e01ef}]/gu;

function code(c: string): string {
  const n = c.codePointAt(0)!;
  const hex = n.toString(16);
  if (n < 0x100) return `\\x${hex.padStart(2, "0")}`;
  return n < 0x10000 ? `\\u${hex.padStart(4, "0")}` : `\\U${hex.padStart(8, "0")}`;
}

export const visibleText = (text: string) =>
  text.replace(HIDDEN, (c) => (c === "\n" || c === "\t" ? c : code(c)));
