import { useCallback, useState } from "react";
import KeywordScan from "./KeywordScan";
import PageButtons from "./HunterPageButtons";
import usePage from "./useHunterPage";

const filters = { all: "All names", checked: "Checked names", available: "Available", unavailable: "Unavailable", unknown: "Unresolved", pending: "Pending" };

export default function GermanDictionary() {
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState("");
  const [prefix, setPrefix] = useState("");
  const [cursors, setCursors] = useState([]);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  const params = new URLSearchParams({ prefix, filter, after: cursors.at(-1) || "" });
  const { data, loading, error } = usePage("/domain-hunter/german-dictionary?" + params, revision);

  function search(event) {
    event.preventDefault();
    setCursors([]);
    setPrefix(draft.trim().normalize("NFC").toLowerCase());
  }

  return <section className="panel hunter-dictionary" aria-labelledby="german-dictionary-title">
    <div className="panel-title"><h2 id="german-dictionary-title">German dictionary</h2></div>
    {data?.source && <p className="hunter-note">
      {data.total.toLocaleString()} distinct .ch names from <a href={data.source.url} target="_blank" rel="noreferrer">{data.source.name}</a> (version {data.source.version}).
    </p>}
    <KeywordScan dictionary onProgress={refresh} />
    <form className="hunter-filters hunter-dictionary-filters" onSubmit={search}>
      <label>Word starts with<input type="search" maxLength={63} value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <button type="submit" className="mini">Search</button>
      <label>Availability<select value={filter} onChange={event => { setFilter(event.target.value); setCursors([]); }}>
        {Object.entries(filters).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
    </form>
    {error && <p className="notice error" role="alert">{error} <button type="button" className="mini" onClick={refresh}>Retry</button></p>}
    {loading && !data && <p className="empty" role="status">Loading dictionary names…</p>}
    {data?.items.length === 0 && <p className="empty">No dictionary names match these filters.</p>}
    {data?.items.length > 0 && <div className="hunter-table"><table aria-label="German dictionary domains">
      <thead><tr><th scope="col">Word</th><th scope="col">.ch domain</th><th scope="col">Availability</th><th scope="col">Registry check</th></tr></thead>
      <tbody>{data.items.map(({ domain, word, status, checkedAt }) => <tr key={domain}>
        <td>{word}</td><td>{domain}</td>
        <td><span className="hunter-status" data-status={status}>{filters[status]}</span></td>
        <td>{checkedAt ? <time dateTime={checkedAt}>{new Date(checkedAt).toLocaleString()}</time> : "—"}</td>
      </tr>)}</tbody>
    </table></div>}
    <PageButtons cursors={cursors} setCursors={setCursors} next={data?.next} loading={loading && !data} />
  </section>;
}
