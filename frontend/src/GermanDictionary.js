import { useCallback, useState } from "react";
import KeywordScan from "./KeywordScan";
import PageButtons from "./HunterPageButtons";
import usePage from "./useHunterPage";

const filters = { all: "All names", checked: "Checked names", available: "Available", unavailable: "Unavailable", unknown: "Unresolved", pending: "Pending" };

function TrendsCoverage({ trends, total }) {
  const sourceLink = <a href={trends.sourceUrl} target="_blank" rel="noreferrer">Trending Now in Switzerland</a>;
  if (!trends.snapshots) return <p className="hunter-note">Waiting for the first snapshot from {sourceLink}.</p>;
  return <p className="hunter-note">
    {trends.matchedWords.toLocaleString()} of {total.toLocaleString()} words appeared in {sourceLink}.{" "}
    {trends.snapshots.toLocaleString()} {trends.snapshots === 1 ? "snapshot" : "snapshots"} saved since{" "}
    <time dateTime={trends.firstFetchedAt}>{new Date(trends.firstFetchedAt).toLocaleDateString()}</time>. Last updated{" "}
    <time dateTime={trends.lastFetchedAt}>{new Date(trends.lastFetchedAt).toLocaleString()}</time>.{" "}
    Counts estimate searches for each trending group. Words without a match have unknown search interest.
  </p>;
}

function TrendObservation({ trend, snapshots }) {
  if (!trend) return snapshots ? "No feed match" : "Awaiting feed";
  return <>
    <strong>{Number.isFinite(trend.volumeLowerBound) ? trend.approxTraffic + " searches" : "Search count unavailable"}</strong>
    <small className="hunter-trend-detail">{trend.query} · <time dateTime={trend.publishedAt}>{new Date(trend.publishedAt).toLocaleString()}</time></small>
  </>;
}

export default function GermanDictionary() {
  const [filter, setFilter] = useState("all");
  const [trendsFilter, setTrendsFilter] = useState("all");
  const [draft, setDraft] = useState("");
  const [prefix, setPrefix] = useState("");
  const [cursors, setCursors] = useState([]);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  const params = new URLSearchParams({ prefix, filter, after: cursors.at(-1) || "" });
  if (trendsFilter === "matched") params.set("trends", "matched");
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
    {data?.trends && <TrendsCoverage trends={data.trends} total={data.total} />}
    <form className="hunter-filters hunter-dictionary-filters" onSubmit={search}>
      <label>Word starts with<input type="search" maxLength={63} value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <button type="submit" className="mini">Search</button>
      <label>Availability<select value={filter} onChange={event => { setFilter(event.target.value); setCursors([]); }}>
        {Object.entries(filters).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <label>Google Trends<select value={trendsFilter} onChange={event => { setTrendsFilter(event.target.value); setCursors([]); }}>
        <option value="all">All words</option><option value="matched">Matched queries</option>
      </select></label>
    </form>
    {error && <p className="notice error" role="alert">{error} <button type="button" className="mini" onClick={refresh}>Retry</button></p>}
    {loading && !data && <p className="empty" role="status">Loading dictionary names…</p>}
    {data?.items.length === 0 && <p className="empty">No dictionary names match these filters.</p>}
    {data?.items.length > 0 && <div className="hunter-table"><table aria-label="German dictionary domains">
      <thead><tr><th scope="col">Word</th><th scope="col">.ch domain</th><th scope="col">Availability</th><th scope="col">Registry check</th>{data.trends && <th scope="col">Google Trends (CH)</th>}</tr></thead>
      <tbody>{data.items.map(({ domain, word, status, checkedAt, trend }) => <tr key={domain}>
        <td><a href={"https://trends.google.com/trends/explore?" + new URLSearchParams({ geo: "CH", q: word })}
          aria-label={`Explore ${word} in Google Trends for Switzerland`} target="_blank" rel="noreferrer">{word}</a></td><td>{domain}</td>
        <td><span className="hunter-status" data-status={status}>{filters[status]}</span></td>
        <td>{checkedAt ? <time dateTime={checkedAt}>{new Date(checkedAt).toLocaleString()}</time> : "—"}</td>
        {data.trends && <td><TrendObservation trend={trend} snapshots={data.trends.snapshots} /></td>}
      </tr>)}</tbody>
    </table></div>}
    <PageButtons cursors={cursors} setCursors={setCursors} next={data?.next} loading={loading && !data} />
  </section>;
}
