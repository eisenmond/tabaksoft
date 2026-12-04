import { useEffect, useState } from "react";
import { api } from "./api/client";
import IndustryDomains from "./IndustryDomains";
import GrailDomains from "./GrailDomains";
import KeywordDomains from "./KeywordDomains";
import "./DomainHunter.css";

const endpoint = "/domain-hunter";
const formatDate = (value) => new Date(value).toLocaleString();

function usePage(path, revision = 0) {
  const [request, setRequest] = useState(null);
  useEffect(() => {
    let current = true;
    const abort = new AbortController();
    setRequest((previous) => previous?.path === path ? { ...previous, error: undefined, loading: true } : { path, loading: true });
    api(path, { signal: abort.signal }).then(
      (data) => { if (current) setRequest({ path, data }); },
      (error) => { if (current) setRequest({ path, error: error.message }); },
    );
    return () => { current = false; abort.abort(); };
  }, [path, revision]);
  return request?.path === path ? request : { loading: true };
}

function PageButtons({ cursors, setCursors, next, loading }) {
  if (!cursors.length && !next) return null;
  return <div className="hunter-pages">
    <button type="button" className="mini" disabled={loading || !cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button>
    <span>Page {cursors.length + 1}</span>
    <button type="button" className="mini" disabled={loading || !next} onClick={() => setCursors([...cursors, next])}>Next</button>
  </div>;
}

function Availability({ length }) {
  const [mode, setMode] = useState("candidates");
  const [kind, setKind] = useState("all");
  const [spelling, setSpelling] = useState("any");
  const [word, setWord] = useState("any");
  const [prefix, setPrefix] = useState("");
  const [cursors, setCursors] = useState([]);
  const [name, setName] = useState("");
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState(null);
  const [checkError, setCheckError] = useState("");
  const [revision, setRevision] = useState(0);
  const isCandidates = mode === "candidates";
  const filters = new URLSearchParams({ length, kind, spelling, word, prefix, after: cursors.at(-1) || "" });
  const { data, error, loading } = usePage(`${endpoint}/${mode}?${filters}`, revision);

  function changeKind(nextKind) {
    setKind(nextKind);
    if (nextKind === "ascii" && spelling === "ä") setSpelling("any");
    setCursors([]);
  }

  async function checkDomain(domain) {
    if (checking) return;
    setName(domain);
    setChecking(true);
    setCheck(null);
    setCheckError("");
    try {
      setCheck(await api(`${endpoint}/check`, { method: "POST", body: JSON.stringify({ domain, short: true }) }));
      setRevision((value) => value + 1);
    } catch (error) {
      setCheckError(error.message);
    } finally {
      setChecking(false);
    }
  }

  return <div className="hunter-layout">
    <section className="panel hunter-results" aria-labelledby="hunter-available">
      <div className="panel-title"><h2 id="hunter-available">{length}-character domains</h2></div>
      <div className="hunter-result-modes" role="group" aria-label="Results type">
        <button className="mini" type="button" aria-pressed={isCandidates} onClick={() => { setMode("candidates"); setCursors([]); }}>Not in zone</button>
        <button className="mini" type="button" aria-pressed={!isCandidates} onClick={() => { setMode("available"); setCursors([]); }}>Confirmed available</button>
      </div>
      <div className="hunter-filters hunter-short-filters">
        <label>Characters<select value={kind} onChange={(event) => changeKind(event.target.value)}>
          <option value="all">Any</option>
          <option value="ascii">A–Z only</option>
          <option value="special">With special characters</option>
          <option value="letters">Letters only</option>
          <option value="numbers">Numbers only</option>
          <option value="mixed">Letters and numbers</option>
        </select></label>
        <label>Spelling<select value={spelling} onChange={(event) => { setSpelling(event.target.value); setCursors([]); }}>
          <option value="any">Any</option><option value="ae">Contains ae</option><option value="ä" disabled={kind === "ascii"}>Contains ä</option>
        </select></label>
        <label>Dictionary<select value={word} onChange={(event) => { setWord(event.target.value); setCursors([]); }}>
          <option value="any">Any name</option>
          <option value="de">Valid German word</option>
          <option value="en">Valid English word</option>
        </select></label>
        <label>Starts with<input value={prefix} maxLength={4} placeholder="e.g. ab" onChange={(event) => { setPrefix(event.target.value); setCursors([]); }} /></label>
      </div>
      {!isCandidates && data?.snapshotCheckedAt && <p className="hunter-note">Bulk availability checked {formatDate(data.snapshotCheckedAt)}.</p>}
      {!isCandidates && data && !data.snapshotCheckedAt && <p className="hunter-note">Showing names verified by the .ch registry.</p>}
      {!isCandidates && data?.snapshotImportedAt && data.items.length > 0 && <p className="hunter-note">Compared with the .ch zone snapshot imported {formatDate(data.snapshotImportedAt)}.</p>}
      {isCandidates && data?.snapshotImportedAt && <p className="hunter-note">These names are absent from the .ch zone snapshot imported {formatDate(data.snapshotImportedAt)}. Select a name to check whether it can be registered.</p>}
      {loading && <p className="empty" role="status">Loading domains…</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {data?.items.length === 0 && <p className="empty">{isCandidates
        ? data.snapshotImportedAt ? (data.next ? "No names outside the zone on this page. Continue to the next page." : "No names outside the zone match these filters.") : "Import a .ch snapshot in Zone index to compare matching names."
        : "No confirmed available domains match these filters."}</p>}
      {data?.items.length > 0 && <ul className="hunter-names">
        {data.items.map(({ domain, checkedAt, status, inZone }) => <li key={domain}>
          <button type="button" disabled={checking} aria-label={isCandidates ? `Check ${domain} availability, ${status === "candidate" ? "unchecked" : status}` : undefined} onClick={() => {
            if (isCandidates) checkDomain(domain);
            else { setName(domain); setCheck(null); setCheckError(""); }
          }}>
            <strong>{domain}</strong>
            {isCandidates && <span className="hunter-status" data-status={status}>{status === "available" ? "Available" : status === "unavailable" ? "Unavailable" : "Unchecked"}</span>}
            {!isCandidates && typeof inZone === "boolean" && <span className="hunter-status" data-status={inZone ? "in-zone" : "not-in-zone"}>{inZone ? "In zone" : "Not in zone"}</span>}
            {checkedAt && <small>Checked {formatDate(checkedAt)}</small>}
          </button>
        </li>)}
      </ul>}
      <PageButtons cursors={cursors} setCursors={setCursors} next={data?.next} loading={loading} />
    </section>
    <section className="panel hunter-check" aria-labelledby="hunter-check">
      <div className="panel-title"><h2 id="hunter-check">Check a name</h2></div>
      <form className="user-form" onSubmit={(event) => { event.preventDefault(); checkDomain(name); }}>
        <label>Domain name<input required disabled={checking} maxLength={40} value={name} placeholder="e.g. aeb.ch" onChange={(event) => { setName(event.target.value); setCheck(null); setCheckError(""); }} /></label>
        <button className="primary" disabled={checking}>{checking ? "Checking…" : "Check availability"}</button>
      </form>
      {check && <p className={`notice ${check.available ? "success" : "error"}`} role="status">
        <strong>{check.domain}</strong> is {check.available ? "available" : "unavailable"} for registration. <small>Checked {formatDate(check.checkedAt)}.</small>
      </p>}
      {checkError && <p className="notice error" role="alert">{checkError}</p>}
      <p className="hunter-note">Checks use the .ch registry’s <a href="https://www.nic.ch/whois/domaincheck/" target="_blank" rel="noreferrer">Domain Check</a> service.</p>
    </section>
  </div>;
}

function ZoneRecords() {
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [cursors, setCursors] = useState([]);
  const filters = new URLSearchParams({ search, cursor: cursors.at(-1) || "" });
  const { data, error, loading } = usePage(`${endpoint}/records?${filters}`);

  return <section className="panel" aria-labelledby="hunter-records">
    <div className="panel-title"><h2 id="hunter-records">DNS records</h2></div>
    <form className="hunter-record-search" onSubmit={(event) => { event.preventDefault(); setSearch(draft.trim()); setCursors([]); }}>
      <label>DNS name prefix<input type="search" value={draft} maxLength={254} placeholder="e.g. switch.ch" onChange={(event) => setDraft(event.target.value)} /></label>
      <button className="primary">Search records</button>
    </form>
    {loading && <p className="empty" role="status">Loading DNS records…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {data?.items.length === 0 && <p className="empty">No DNS records match this prefix.</p>}
    {data?.items.length > 0 && <div className="hunter-table"><table>
      <thead><tr><th scope="col">Owner</th><th scope="col">TTL</th><th scope="col">Class</th><th scope="col">Type</th><th scope="col">Value</th></tr></thead>
      <tbody>{data.items.map((item) => <tr key={item._id}>
        <td>{item.owner}</td><td>{item.ttl}</td><td>{item.class}</td><td>{item.type}</td><td>{item.value}</td>
      </tr>)}</tbody>
    </table></div>}
    <PageButtons cursors={cursors} setCursors={setCursors} next={data?.next} loading={loading} />
  </section>;
}

function ZoneIndex() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [now, setNow] = useState(Date.now);
  const running = status?.state === "running";

  useEffect(() => {
    let current = true;
    let timer;
    async function refreshStatus() {
      try {
        const result = await api(`${endpoint}/status`);
        if (!current) return;
        setStatus(result);
        setNow(Date.now());
        if (result.state === "running") timer = setTimeout(refreshStatus, 5000);
      } catch (error) {
        if (current) setError(error.message);
      }
    }
    refreshStatus();
    return () => { current = false; clearTimeout(timer); };
  }, [running]);

  async function importZone(event) {
    event.preventDefault();
    setStarting(true);
    setError("");
    try {
      setStatus(await api(`${endpoint}/import`, { method: "POST", body: JSON.stringify({ acceptSwitchTerms: agreed }) }));
      setAgreed(false);
    } catch (error) {
      setError(error.message);
    } finally {
      setStarting(false);
    }
  }

  const cooldown = status?.nextImportAt && new Date(status.nextImportAt).getTime() > now;
  useEffect(() => {
    if (!cooldown || running) return;
    const timer = setTimeout(() => setNow(Date.now()), new Date(status.nextImportAt).getTime() - now + 50);
    return () => clearTimeout(timer);
  }, [cooldown, now, running, status?.nextImportAt]);

  return <div className="hunter-zone">
    <section className="panel" aria-labelledby="hunter-zone">
      <div className="panel-title"><h2 id="hunter-zone">.ch zone snapshot</h2></div>
      <p className="hunter-note">Switch provides the delegated .ch DNS records through a signed zone transfer.</p>
      {!status && !error && <p className="empty" role="status">Loading snapshot status…</p>}
      {status?.snapshot && <dl className="hunter-summary">
        <div><dt>Records</dt><dd>{status.snapshot.recordCount.toLocaleString()}</dd></div>
        <div><dt>SOA serial</dt><dd>{status.snapshot.serial}</dd></div>
        <div><dt>Imported</dt><dd>{formatDate(status.snapshot.importedAt)}</dd></div>
      </dl>}
      {status && !status.snapshot && <p className="empty">No zone snapshot has been imported.</p>}
      {running && <p className="empty" role="status">Importing the .ch zone…</p>}
      {(error || status?.error) && <p className="notice error" role="alert">{error || status.error}</p>}
      {status && !status.configured && <p className="hunter-note">Configure the Switch TSIG key on the API server to enable imports.</p>}
      {cooldown && !running && <p className="hunter-note">Next transfer available {formatDate(status.nextImportAt)}.</p>}
      {status?.configured && !cooldown && !running && <form className="hunter-import" onSubmit={importZone}>
        <label><input type="checkbox" required checked={agreed} onChange={(event) => setAgreed(event.target.checked)} /> I’ll use the zone data for a purpose permitted by the <a href="https://portal.switch.ch/pub/open-data/" target="_blank" rel="noreferrer">Switch Open Data terms</a>.</label>
        <button className="primary" disabled={!agreed || starting}>{starting ? "Starting…" : "Import .ch zone"}</button>
      </form>}
    </section>
    {status?.snapshot && <ZoneRecords key={status.snapshot.importedAt} />}
  </div>;
}

function KeywordPage({ words }) {
  const { data, error, loading } = usePage(`${endpoint}/keywords?words=${words}`);
  return <section className="panel hunter-keywords" aria-labelledby="hunter-keywords-title">
    <div className="panel-title"><h2 id="hunter-keywords-title">{words}-word domains</h2></div>
    <p className="hunter-note">Compare each English keyword with its German counterpart. The word count uses the English phrase.</p>
    {loading && <p className="empty" role="status">Loading keyword domains…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {data && <KeywordDomains items={data.items} />}
  </section>;
}

export default function DomainHunter() {
  const [view, setView] = useState("3");
  return <>
    <header className="page-header hunter-header"><div>
      <h1>Domain Hunter</h1><p>Find .ch domains by keyword, name length or industry.</p>
    </div></header>
    <nav className="hunter-tabs" aria-label="Domain Hunter views">
      <button type="button" aria-pressed={view === "3"} onClick={() => setView("3")}>3-character domains</button>
      <button type="button" aria-pressed={view === "4"} onClick={() => setView("4")}>4-character domains</button>
      <button type="button" aria-pressed={view === "1-word"} onClick={() => setView("1-word")}>1-word domains</button>
      <button type="button" aria-pressed={view === "2-word"} onClick={() => setView("2-word")}>2-word domains</button>
      <button type="button" aria-pressed={view === "grails"} onClick={() => setView("grails")}>Grail domains</button>
      <button type="button" aria-pressed={view === "industries"} onClick={() => setView("industries")}>Industries</button>
      <button type="button" aria-pressed={view === "zone"} onClick={() => setView("zone")}>Zone index</button>
    </nav>
    {view === "zone" && <ZoneIndex />}
    {view === "industries" && <IndustryDomains />}
    {view === "grails" && <GrailDomains />}
    {view === "1-word" && <KeywordPage key={view} words={1} />}
    {view === "2-word" && <KeywordPage key={view} words={2} />}
    {(view === "3" || view === "4") && <Availability key={view} length={view} />}
  </>;
}
