export function paise(s: string) {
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
