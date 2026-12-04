import { useEffect, useRef, useState } from "react";
import { api } from "./api/client";

const endpoint = "/domain-hunter";
const languages = { de: "German", en: "English" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", currencyDisplay: "code", maximumFractionDigits: 0 });
const pageSize = 32;

function webLink(value) {
  return typeof value === "string" && /^https:\/\//i.test(value) ? value : null;
}

function registrationStatus(available) {
  if (available === true) return "Available";
  if (available === false) return "Unavailable";
  return "Unchecked";
}

function matchesStatus(row, status) {
  if (status === "not-in-zone") return row.inZone === false;
  if (status === "in-zone") return row.inZone === true;
  if (status === "available") return row.available === true;
  if (status === "unchecked") return row.available == null;
  return true;
}

export default function GrailDomains() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [language, setLanguage] = useState("all");
  const [sector, setSector] = useState("");
  const [wordCount, setWordCount] = useState("");
  const [page, setPage] = useState(1);
  const [checking, setChecking] = useState("");
  const [checkMessage, setCheckMessage] = useState("");
  const [checkError, setCheckError] = useState("");
  const activeCheck = useRef(null);

  useEffect(() => {
    const request = new AbortController();
    api(`${endpoint}/grails`, { signal: request.signal }).then((data) => {
      if (request.signal.aborted) return;
      setResult(data);
      const initialStatus = data.items.some(({ available }) => available === true) ? "available" : data.snapshotImportedAt ? "not-in-zone" : "all";
      setStatus((current) => current || initialStatus);
    }).catch((error) => {
      if (!request.signal.aborted) setError(error.message);
    });
    return () => {
      request.abort();
      activeCheck.current?.abort();
    };
  }, []);

  async function checkDomain(domain) {
    if (activeCheck.current) return;
    const request = new AbortController();
    activeCheck.current = request;
    setChecking(domain);
    setCheckMessage("");
    setCheckError("");

    try {
      const check = await api(`${endpoint}/check`, {
        method: "POST",
        body: JSON.stringify({ domain }),
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      setResult((previous) => ({
        ...previous,
        items: previous.items.map((row) => row.domain === domain ? { ...row, available: check.available, checkedAt: check.checkedAt } : row),
      }));
      setCheckMessage(`${check.domain} is ${registrationStatus(check.available).toLowerCase()} for registration.`);
    } catch (error) {
      if (!request.signal.aborted) setCheckError(error.message);
    } finally {
      activeCheck.current = null;
      if (!request.signal.aborted) setChecking("");
    }
  }

  const items = result?.items || [];
  const sectors = [...new Set(items.map((item) => item.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const wordCounts = [...new Set(items.map((item) => item.words).filter((count) => Number.isInteger(count) && count > 0))].sort((a, b) => a - b);
  const hasLanguage = items.some((item) => languages[item.language]);
  const snapshot = result?.snapshotImportedAt;
  const selectedStatus = status || "all";
  const visible = items.filter((row) => {
    const rowLanguage = languages[row.language] ? row.language : "other";
    return (language === "all" || rowLanguage === language)
      && (!sector || row.sector === sector)
      && (!wordCount || row.words === Number(wordCount))
      && matchesStatus(row, selectedStatus);
  });
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  const visiblePage = Math.min(page, totalPages);
  const pageItems = visible.slice((visiblePage - 1) * pageSize, visiblePage * pageSize);
  const source = result?.source;
  const sourceUrl = webLink(source?.url);
  const licenseUrl = webLink(source?.licenseUrl);

  return <section className="panel hunter-grails" aria-labelledby="hunter-grails-title">
    <div className="panel-title"><h2 id="hunter-grails-title">Grail domains</h2></div>
    <p className="hunter-note">Explore .ch names whose matching .com sold, ranked by the publicly reported sale price in US dollars.</p>
    <div className="hunter-filters hunter-grail-filters">
      <label>Status<select value={selectedStatus} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
        <option value="all">Any status</option>
        <option value="not-in-zone" disabled={!snapshot}>Not in zone</option>
        <option value="in-zone" disabled={!snapshot}>In zone</option>
        <option value="available">Confirmed available</option>
        <option value="unchecked">Unchecked</option>
      </select></label>
      {hasLanguage && <label>Language<select value={language} onChange={(event) => { setLanguage(event.target.value); setPage(1); }}>
        <option value="all">Any language</option><option value="de">German</option><option value="en">English</option><option value="other">Other or unclassified</option>
      </select></label>}
      {sectors.length > 0 && <label>Sector<select value={sector} onChange={(event) => { setSector(event.target.value); setPage(1); }}>
        <option value="">All sectors</option>
        {sectors.map((name) => <option key={name} value={name}>{name}</option>)}
      </select></label>}
      {wordCounts.length > 0 && <label>Word count<select value={wordCount} onChange={(event) => { setWordCount(event.target.value); setPage(1); }}>
        <option value="">Any length</option>
        {wordCounts.map((count) => <option key={count} value={count}>{count} {count === 1 ? "word" : "words"}</option>)}
      </select></label>}
    </div>
    {result && <p className="hunter-note">{snapshot
      ? <>Compared with the .ch snapshot imported <time dateTime={snapshot}>{new Date(snapshot).toLocaleString()}</time>. Registration status is checked separately.</>
      : "Import a .ch snapshot in Zone index to compare these names."}</p>}
    {!result && !error && <p className="empty" role="status">Loading grail domains…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {checkError && <p className="notice error" role="alert">{checkError}</p>}
    <div className="hunter-grail-feedback" role="status">
      {(checking || checkMessage) && <p className="hunter-note">{checking ? `Checking ${checking}…` : checkMessage}</p>}
    </div>
    {result && !visible.length && <p className="empty">No grail domains match these filters.</p>}
    {pageItems.length > 0 && <ul className="hunter-industry-list" aria-label="Ranked grail domains">
      {pageItems.map(({ domain, sourceDomain, salePriceUsd, saleYear, sourceUrl, priceNote, sector, language, words, inZone, available, checkedAt }) => {
        const registration = registrationStatus(available);
        const details = [sector, languages[language], words && `${words} ${words === 1 ? "word" : "words"}`].filter(Boolean);
        const reportUrl = webLink(sourceUrl);
        return <li key={domain}>
          <div className="hunter-industry-name">
            <strong>{domain}</strong>
            {details.length > 0 && <small>{details.join(" · ")}</small>}
          </div>
          <div className="hunter-grail-sale">
            <small>Reported .com sale</small>
            <strong>{Number.isFinite(salePriceUsd) ? usd.format(salePriceUsd) : "Price unavailable"}</strong>
            <small>{reportUrl
              ? <a href={reportUrl} target="_blank" rel="noreferrer" aria-label={`Sale report for ${sourceDomain}`}>{sourceDomain}</a>
              : sourceDomain}{saleYear && ` · ${saleYear}`}</small>
            {priceNote && <small>{priceNote}</small>}
          </div>
          <div className="hunter-industry-status">
            <div className="hunter-industry-badges">
              {typeof inZone === "boolean" && <span className="hunter-status" data-status={inZone ? "in-zone" : "not-in-zone"}>{inZone ? "In zone" : "Not in zone"}</span>}
              <span className="hunter-status" data-status={registration.toLowerCase()}>{registration}</span>
            </div>
            {checkedAt && <time dateTime={checkedAt}>Checked {new Date(checkedAt).toLocaleString()}</time>}
          </div>
          <button type="button" className="mini" disabled={!!checking} aria-label={`Check ${domain} availability`} onClick={() => checkDomain(domain)}>
            {checking === domain ? "Checking…" : checkedAt ? "Recheck" : "Check"}
          </button>
        </li>;
      })}
    </ul>}
    {totalPages > 1 && <nav className="hunter-pages" aria-label="Grail domains pages">
      <button type="button" className="mini" disabled={visiblePage === 1} onClick={() => setPage(visiblePage - 1)}>Previous</button>
      <span>Page {visiblePage} of {totalPages}</span>
      <button type="button" className="mini" disabled={visiblePage === totalPages} onClick={() => setPage(visiblePage + 1)}>Next</button>
    </nav>}
    {source?.name && <p className="hunter-note">
      Adapted from the published .com sales rankings of{" "}{sourceUrl ? <a href={sourceUrl} target="_blank" rel="noreferrer">{source.name}</a> : source.name}
      {source.accessedOn ? <> (accessed <time dateTime={source.accessedOn}>{source.accessedOn}</time>)</> : ""}
      {source.license && <> · {licenseUrl ? <a href={licenseUrl} target="_blank" rel="noreferrer">{source.license}</a> : source.license}</>}
    </p>}
  </section>;
}
