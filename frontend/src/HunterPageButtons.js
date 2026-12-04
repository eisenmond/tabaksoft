export default function PageButtons({ cursors, setCursors, next, loading }) {
  if (!cursors.length && !next) return null;
  return <div className="hunter-pages">
    <button type="button" className="mini" disabled={loading || !cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button>
    <span>Page {cursors.length + 1}</span>
    <button type="button" className="mini" disabled={loading || !next} onClick={() => setCursors([...cursors, next])}>Next</button>
  </div>;
}
