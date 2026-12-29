// What differs between two wordings, in whole words, with a little of the
// unchanged text around it. -> { start, removed, added, end }
const CONTEXT = 60;

export function wordChange(before, after) {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  const shortest = Math.min(a.length, b.length);
  let head = 0;
  while (head < shortest && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < shortest - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const start = b.slice(0, head).join('');
  const end = b.slice(b.length - tail).join('');
  return {
    start: start.length > CONTEXT ? `…${start.slice(-CONTEXT).replace(/^\S*\s/, '')}` : start,
    removed: a.slice(head, a.length - tail).join('').trim(),
    added: b.slice(head, b.length - tail).join(''),
    end: end.length > CONTEXT ? `${end.slice(0, CONTEXT).replace(/\s\S*$/, '')}…` : end,
  };
}
