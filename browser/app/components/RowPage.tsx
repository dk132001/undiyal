import { useState, type ReactNode } from "react";

// Only bound the presentation. Consumers keep the original array and use
// offset for row edits, duplicate flags and per-payment exceptions.
export function RowPage<T>({ rows, label, size = 40, children }: {
  rows: readonly T[];
  label: string;
  size?: number;
  children: (page: readonly T[], offset: number) => ReactNode;
}) {
  const [requested, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(rows.length / size) - 1);
  const page = Math.min(requested, last);
  const start = page * size;
  const end = Math.min(start + size, rows.length);
  return <>
    {last > 0 && <nav aria-label={label} style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBlock:8}}>
      <button type="button" className="btn-ghost" disabled={!page} aria-label="Previous page" onClick={()=>setPage(page-1)}>←</button>
      <span aria-live="polite">{start+1}–{end} / {rows.length}</span>
      <select aria-label="Go to page" style={{width:"auto",maxWidth:90}} value={page} onChange={e=>setPage(Number(e.target.value))}>
        {Array.from({length:last+1},(_,i)=><option key={i} value={i}>{i+1}</option>)}
      </select>
      <button type="button" className="btn-ghost" disabled={page===last} aria-label="Next page" onClick={()=>setPage(page+1)}>→</button>
    </nav>}
    {children(rows.slice(start,end),start)}
  </>;
}
