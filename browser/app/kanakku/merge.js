export function reference(row) {
  const raw =
    row.ref?.trim() ||
    row.name.match(/\bUPI\s*\/\s*(?:(?:DR|CR)\s*\/\s*)?(\d{8,22})\b/i)?.[1] ||
    row.name.match(/\b(?:UTR|RRN|IMPS|NEFT)[ /:#-]+([a-z0-9]{9,24})\b/i)?.[1];
  return raw &&
    /^[a-z0-9-]{5,40}$/i.test(raw) &&
    /\d/.test(raw) &&
    !/^0+$/.test(raw)
    ? raw.toUpperCase()
    : "";
}
// Match occurrences one-to-one across overlapping exports. Conflicting
// references or closing balances distinguish otherwise identical payments.
export function merge(batches, keep = new Set()) {
  const matches = [];
  const result = [],
    refs = new Map(),
    index = new Map();
  let duplicates = 0;
  for (const [file, list] of batches.entries()) {
    const matched = new Set();
    for (const [position, row] of list.entries()) {
      const token = file + "-" + position;
      function skip(item, reason) {
        if (file === 0) return false;
        matches.push({ token, row, original: item.row, reason });
        if (keep.has(token)) return false;
        matched.add(item);
        duplicates++;
        return true;
      }
      const prefix = JSON.stringify([row.account || "", row.time, row.amount]);
      const ref = reference(row),
        id = prefix + ":" + ref;
      const key =
        prefix + row.name.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
      const group = index.get(key) || [];
      if (ref && refs.has(id) && skip(refs.get(id), "Same reference")) continue;
      const same = group.find(
        (item) =>
          item.file !== file &&
          !matched.has(item) &&
          (!ref || !item.ref || ref === item.ref) &&
          (!Number.isFinite(row.balance) ||
            !Number.isFinite(item.balance) ||
            row.balance === item.balance),
      );
      if (
        same &&
        !refs.has(id) &&
        skip(same, "Same date, amount and description")
      ) {
        same.ref ||= ref;
        if (ref) {
          refs.set(id, same);
          same.row.ref ||= ref;
        }
        if (!Number.isFinite(same.balance)) same.balance = row.balance;
        continue;
      }
      const item = { file, ref, balance: row.balance, row };
      if (ref) refs.set(id, item);
      group.push(item);
      index.set(key, group);
      result.push(row);
    }
  }
  return { result, duplicates, matches };
}
export function transfers(list, accounts) {
  const lookup = new Map(),
    pairs = new Map();
  for (const account of accounts)
    for (const token of account.ids) lookup.set(token, account.id);
  const found = new Map();
  for (const r of list) {
    const tokens =
      r.name.toLowerCase().match(/[a-z0-9._-]+@[a-z0-9.-]+|\b\d{8,20}\b/g) ||
      [];
    const id = tokens
      .map((t) => lookup.get(t))
      .find((v) => v && v !== r.account);
    if (id) found.set(r, "Own account");
    const ref = reference(r);
    if (!ref || !r.account || !accounts.some((a) => a.id === r.account))
      continue;
    const key = [ref, r.time, Math.abs(r.amount)].join(":");
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(r);
  }
  for (const pair of pairs.values()) {
    const [a, b] = pair;
    if (
      pair.length === 2 &&
      a.account !== b.account &&
      a.amount === -b.amount
    ) {
      found.set(a, "Matched transfer");
      found.set(b, "Matched transfer");
    }
  }
  return found;
}
export function markTransfers(list, accounts) {
  const found = transfers(list, accounts);
  for (const r of list) {
    if (r.manual) continue;
    if (found.has(r)) {
      r.prior ??= { category: r.category, inferred: r.inferred };
      r.category = "Self transfer";
      r.inferred = false;
      r.transfer = found.get(r);
    } else if (r.prior) {
      Object.assign(r, r.prior);
      delete r.prior;
      delete r.transfer;
    }
  }
}
