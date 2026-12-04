import { useEffect, useRef, useState } from "react";
import { api } from "./api/client";

const endpoint = "/domain-hunter";
const languages = { de: "German", en: "English" };
const emptyIndustry = { name: "", germanTerms: "", englishTerms: "" };

function statusOf(available) {
  if (available === true) return "Available";
  if (available === false) return "Unavailable";
  return "Unchecked";
}

export default function IndustryDomains() {
  const [sectors, setSectors] = useState(null);
  const [sector, setSector] = useState("");
  const [language, setLanguage] = useState("all");
  const [wordCount, setWordCount] = useState("any");
  const [statusFilter, setStatusFilter] = useState("");
  const [catalogueError, setCatalogueError] = useState("");
  const [result, setResult] = useState(null);
  const [checks, setChecks] = useState({});
  const [checking, setChecking] = useState("");
  const [checkMessage, setCheckMessage] = useState("");
  const [checkError, setCheckError] = useState("");
  const [showIndustryForm, setShowIndustryForm] = useState(false);
  const [industry, setIndustry] = useState(emptyIndustry);
  const [savingIndustry, setSavingIndustry] = useState(false);
  const [industryError, setIndustryError] = useState("");
  const activeCheck = useRef(null);

  useEffect(() => {
    const request = new AbortController();
    api(`${endpoint}/industries`, { signal: request.signal }).then(({ sectors }) => {
      if (request.signal.aborted) return;
      setSectors(sectors);
      setSector(sectors.find(({ id }) => id === "cleaning")?.id || sectors[0]?.id || "");
    }).catch((error) => {
      if (!request.signal.aborted) setCatalogueError(error.message);
    });
    return () => request.abort();
  }, []);

  const query = sector ? `${endpoint}/industries/${encodeURIComponent(sector)}?${new URLSearchParams({ language })}` : "";
  useEffect(() => {
    if (!query) return;
    const request = new AbortController();
    api(query, { signal: request.signal }).then(({ items, snapshotImportedAt }) => {
      if (!request.signal.aborted) setResult({ query, items, snapshotImportedAt });
    }).catch((error) => {
      if (!request.signal.aborted) setResult({ query, error: error.message });
    });
    return () => request.abort();
  }, [query]);

  useEffect(() => () => activeCheck.current?.abort(), []);

  async function addIndustry(event) {
    event.preventDefault();
    setIndustryError("");
    if (!industry.germanTerms.trim() && !industry.englishTerms.trim()) {
      setIndustryError("Enter at least one German or English search term.");
      return;
    }

    setSavingIndustry(true);
    try {
      const { sector: added } = await api(`${endpoint}/industries`, {
        method: "POST",
        body: JSON.stringify(industry),
      });
      setSectors((current) => [...(current || []), added]);
      setSector(added.id);
      setLanguage("all");
      setWordCount("any");
      setStatusFilter("");
      setIndustry(emptyIndustry);
      setShowIndustryForm(false);
      setCheckMessage(`${added.name} was added.`);
    } catch (error) {
      setIndustryError(error.message);
    } finally {
      setSavingIndustry(false);
    }
  }

  async function checkDomains(domains) {
    if (activeCheck.current) return;
    const request = new AbortController();
    activeCheck.current = request;
    setCheckMessage("");
    setCheckError("");
    const completed = [];

    try {
      for (const domain of domains) {
        if (request.signal.aborted) return;
        setChecking(domain);
        const check = await api(`${endpoint}/check`, {
          method: "POST",
          body: JSON.stringify({ domain }),
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        completed.push(check);
        setChecks((current) => ({ ...current, [domain]: check }));
      }
    } catch (error) {
      if (!request.signal.aborted) setCheckError(error.message);
    } finally {
      activeCheck.current = null;
      if (!request.signal.aborted) {
        setChecking("");
        if (completed.length === 1) {
          const [check] = completed;
          setCheckMessage(`${check.domain} is ${statusOf(check.available).toLowerCase()} for registration.`);
        } else if (completed.length > 1) {
          const availableCount = completed.filter((check) => check.available).length;
          setCheckMessage(`${completed.length} domains checked. ${availableCount} available.`);
        }
      }
    }
  }

  const visibleResult = result?.query === query ? result : null;
  const rows = (visibleResult?.items || []).map((row) => {
    const check = checks[row.domain];
    if (!check || (row.checkedAt && Date.parse(row.checkedAt) > Date.parse(check.checkedAt))) return row;
    return { ...row, available: check.available, checkedAt: check.checkedAt };
  });
  const hasSnapshot = Boolean(visibleResult?.snapshotImportedAt);
  let selectedStatus = statusFilter || (hasSnapshot ? "not-in-zone" : "all");
  if (selectedStatus === "not-in-zone" && !hasSnapshot) selectedStatus = "all";
  const visibleRows = rows.filter(({ available, inZone, words }) => {
    if (wordCount !== "any" && words !== Number(wordCount)) return false;
    if (selectedStatus === "all") return true;
    if (selectedStatus === "not-in-zone") return inZone === false;
    return statusOf(available).toLowerCase() === selectedStatus;
  });
  const topUnchecked = visibleRows.filter(({ available }) => available == null).slice(0, 5).map(({ domain }) => domain);
  const loading = (!sectors && !catalogueError) || (query && !visibleResult);
  const error = catalogueError || visibleResult?.error;

  return <section className="panel hunter-industry" aria-labelledby="hunter-industries">
    <div className="panel-title hunter-industry-title">
      <h2 id="hunter-industries">Industry domains</h2>
      <button className="mini" type="button" aria-expanded={showIndustryForm} aria-controls={showIndustryForm ? "hunter-industry-form" : undefined} onClick={() => setShowIndustryForm(!showIndustryForm)}>{showIndustryForm ? "Close form" : "Add industry"}</button>
    </div>
    {showIndustryForm && <form className="hunter-industry-form" id="hunter-industry-form" onSubmit={addIndustry}>
      <label>Industry name<input value={industry.name} required onChange={(event) => setIndustry({ ...industry, name: event.target.value })} placeholder="e.g. Building maintenance" /></label>
      <p className="hunter-note">Enter one search term per line in either language. Put the main industry term first, followed by related services.</p>
      <div className="hunter-industry-terms">
        <label>German terms<textarea rows={4} value={industry.germanTerms} onChange={(event) => setIndustry({ ...industry, germanTerms: event.target.value })} placeholder={"Hauswartung\nGebäudeunterhalt"} /></label>
        <label>English terms<textarea rows={4} value={industry.englishTerms} onChange={(event) => setIndustry({ ...industry, englishTerms: event.target.value })} placeholder={"Building maintenance\nFacility services"} /></label>
      </div>
      {industryError && <p className="notice error" role="alert">{industryError}</p>}
      <button className="primary" disabled={savingIndustry}>{savingIndustry ? "Adding…" : "Add industry"}</button>
    </form>}
    <div className="hunter-filters hunter-industry-filters">
      <label>Industry<select value={sector} onChange={(event) => setSector(event.target.value)} disabled={!!checking || !sectors?.length}>
        {!sectors?.length && <option value="">Select an industry</option>}
        {sectors?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Language<select value={language} onChange={(event) => setLanguage(event.target.value)} disabled={!!checking}>
        <option value="all">German and English</option><option value="de">German</option><option value="en">English</option>
      </select></label>
      <label>Word count<select value={wordCount} onChange={(event) => setWordCount(event.target.value)}>
        <option value="any">Any length</option><option value="1">1 word</option><option value="2">2 words</option>
      </select></label>
      <label>Status<select value={selectedStatus} onChange={(event) => setStatusFilter(event.target.value)}>
        <option value="all">Any status</option><option value="available">Available only</option><option value="unchecked">Unchecked only</option>
        <option value="not-in-zone" disabled={!hasSnapshot}>Not in zone</option>
      </select></label>
    </div>
    <div className="hunter-industry-tools">
      <p className="hunter-note">The score out of 100 favors names that directly describe the industry. Shorter names tend to score higher, and established multiword services can still rank highly.</p>
      <button className="mini" type="button" disabled={!!checking || !topUnchecked.length} onClick={() => checkDomains(topUnchecked)}>
        Check top {topUnchecked.length || 5}
      </button>
    </div>
    {loading && <p className="empty" role="status">Loading industry domains…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {checkError && <p className="notice error" role="alert">{checkError}</p>}
    {(checking || checkMessage) && <p className="hunter-note" role="status">{checking ? `Checking ${checking}…` : checkMessage}</p>}
    {!loading && !error && !visibleRows.length && <p className="empty">No industry domains match these filters.</p>}
    {visibleRows.length > 0 && <ul className="hunter-industry-list" aria-label="Ranked industry domains">
      {visibleRows.map(({ domain, term, language, score, words, available, checkedAt, inZone }) => <li key={`${domain}-${language}`}>
        <div className="hunter-industry-name">
          <strong>{domain}</strong>
          <small>{term} · {languages[language]} · {words} {words === 1 ? "word" : "words"}</small>
        </div>
        <div className="hunter-industry-score">
          <span aria-hidden="true">{score}<small>/100</small></span>
          <meter min={0} max={100} value={score} aria-label="Sector importance" />
        </div>
        <div className="hunter-industry-status">
          <div className="hunter-industry-badges">
            <span className="hunter-status" data-status={statusOf(available).toLowerCase()}>{statusOf(available)}</span>
            {typeof inZone === "boolean" && <span className="hunter-status" data-status={inZone ? "in-zone" : "not-in-zone"}>{inZone ? "In zone" : "Not in zone"}</span>}
          </div>
          {checkedAt && <time dateTime={checkedAt}>Checked {new Date(checkedAt).toLocaleString()}</time>}
        </div>
        <button type="button" className="mini" disabled={!!checking} aria-label={`Check ${domain} availability`} onClick={() => checkDomains([domain])}>
          {checking === domain ? "Checking…" : checkedAt ? "Recheck" : "Check"}
        </button>
      </li>)}
    </ul>}
  </section>;
}
