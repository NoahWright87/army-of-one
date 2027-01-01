/**
 * Wraps the selected part of a sign's text in a markup tag (`[gold]…[/gold]`), or all of it when
 * nothing is selected. Pressing the same button again takes the tag off. Returns the new text
 * and selection.
 */
export function toggleTag(
  text: string,
  from: number,
  to: number,
  tag: string,
): { text: string; from: number; to: number } {
  const [open, close] = [`[${tag}]`, `[/${tag}]`];
  if (from === to) [from, to] = [0, text.length];
  const inner = text.slice(from, to);
  const [before, after] = [text.slice(0, from), text.slice(to)];
  if (before.endsWith(open) && after.startsWith(close)) {
    const start = from - open.length;
    return {
      text: before.slice(0, start) + inner + after.slice(close.length),
      from: start,
      to: start + inner.length,
    };
  }
  if (inner.startsWith(open) && inner.endsWith(close)) {
    const bare = inner.slice(open.length, -close.length);
    return { text: before + bare + after, from, to: from + bare.length };
  }
  return {
    text: before + open + inner + close + after,
    from: from + open.length,
    to: to + open.length,
  };
}
