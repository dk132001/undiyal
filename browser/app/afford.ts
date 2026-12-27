export function paise(s: string) {
  s = s.trim();
  if (/^\d{1,2}(,\d{2})*,\d{3}(\.\d{1,2})?$/.test(s)) s = s.replace(/,/g, "");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, fraction = ""] = s.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function check(
  price: string,
  income: string,
  goal: string,
  bills: string,
  limit: number,
  spent: number,
) {
  const p = paise(price),
    i = paise(income),
    g = paise(goal),
    b = paise(bills);
  if (p === null || !p || i === null || g === null || b === null || !i)
    return null;
  const ceiling = Math.min(limit || Infinity, i - g);
  const room = ceiling - spent - b;
  return { room, after: room - p, ceiling };
}

export type Cycle = "monthly" | "weekly" | "daily" | "irregular";
const day = 86400000;
function iso(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}
function stamp(s: string) {
  const n = Date.parse(s);
  return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(n) && iso(n) === s
    ? n
    : NaN;
}
export function windowFor(
  kind: Cycle,
  today: string,
  anchor: string,
  end: string,
) {
  const now = stamp(today);
  if (!Number.isFinite(now)) return null;
  let start = now,
    next = now + day;
  if (kind === "monthly") {
    const d = Number(anchor);
    if (!Number.isInteger(d) || d < 1 || d > 31) return null;
    const y = new Date(now).getUTCFullYear(),
      m = new Date(now).getUTCMonth();
    const payday = (offset: number) =>
      Date.UTC(
        y,
        m + offset,
        Math.min(d, new Date(Date.UTC(y, m + offset + 1, 0)).getUTCDate()),
      );
    const offset = payday(0) > now ? -1 : 0;
    start = payday(offset);
    next = payday(offset + 1);
  } else if (kind === "weekly") {
    const first = stamp(anchor);
    if (!(first <= now)) return null;
    start = now - ((now - first) % (7 * day));
    next = start + 7 * day;
  } else if (kind === "irregular") {
    start = stamp(anchor);
    next = stamp(end);
    if (!(start <= now && now < next)) return null;
  } else if (kind !== "daily") return null;
  return { start: iso(start), next: iso(next), days: (next - now) / day };
}
export function unpaidBefore(
  bills: { paid?: boolean; dueDate: string; paise: number }[],
  next: string,
) {
  return bills.reduce(
    (sum, b) => sum + (!b.paid && b.dueDate < next ? b.paise : 0),
    0,
  );
}
export function estimate(
  income: string,
  reserve: string,
  spent: number,
  bills: number,
  days: number,
) {
  const pay = paise(income),
    save = paise(reserve);
  if (pay === null || save === null || days < 1) return null;
  const room = pay - save - spent - bills;
  return { room, daily: Math.max(0, Math.floor(room / days)) };
}
