import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api/client";
import KeywordScan from "./KeywordScan";
import usePage from "./useHunterPage";

function KeywordName({ name, checking, onCheck }) {
  const { domain, keyword, available, checkedAt } = name;
  const status = available == null ? "Unchecked" : available ? "Available" : "Unavailable";
  return <td>
    <div className="hunter-industry-name"><strong>{domain}</strong><small>{keyword}</small></div>
    <div className="hunter-industry-status">
      <span className="hunter-status" data-status={status.toLowerCase()}>{status}</span>
      {checkedAt && <time dateTime={checkedAt}>Checked {new Date(checkedAt).toLocaleString()}</time>}
    </div>
    <button type="button" className="mini" disabled={Boolean(checking)} aria-label={`Check ${domain} availability`} onClick={() => onCheck(domain)}>
      {checking === domain ? "Checking…" : checkedAt ? "Recheck" : "Check"}
    </button>
  </td>;
}

export default function KeywordDomains({ words, language, onLanguageChange }) {
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const params = new URLSearchParams({ words, language, page, filter, q: query });
  const { data, error, loading } = usePage(`/domain-hunter/keywords?${params}`, revision);
  const [checking, setChecking] = useState("");
  const [checkError, setCheckError] = useState("");
  const [message, setMessage] = useState("");
  const activeCheck = useRef(null);
  useEffect(() => () => activeCheck.current?.abort(), []);

  async function checkDomain(domain) {
    if (activeCheck.current) return;
    const request = new AbortController();
    activeCheck.current = request;
    setChecking(domain);
    setCheckError("");
    setMessage("");
    try {
      const check = await api("/domain-hunter/check", { method: "POST", body: JSON.stringify({ domain }), signal: request.signal });
      if (request.signal.aborted) return;
      setMessage(`${domain} is ${check.available ? "available" : "unavailable"} for registration.`);
      refresh();
    } catch (error) {
      if (!request.signal.aborted) setCheckError(error.message);
    } finally {
      activeCheck.current = null;
      if (!request.signal.aborted) setChecking("");
    }
  }

  const totals = data?.totals;
  const pages = data && Math.max(1, Math.ceil(data.filteredTotal / data.pageSize));
  return <section className="panel hunter-keywords" aria-labelledby="hunter-keywords-title">
    <div className="panel-title"><h2 id="hunter-keywords-title">{words}-word domains</h2></div>
    <p className="hunter-note">Showing pairs with {words === 1 ? "one" : "two"} {language === "german" ? "German" : "English"} {words === 1 ? "word" : "words"}.</p>
    <KeywordScan onProgress={refresh} />
    {totals && <dl className="hunter-summary" aria-label="Keyword availability totals">
      <div><dt>Keyword pairs</dt><dd>{totals.pairs.toLocaleString()}</dd></div>
      <div><dt>English available</dt><dd>{totals.englishAvailable.toLocaleString()}</dd></div>
      <div><dt>German available</dt><dd>{totals.germanAvailable.toLocaleString()}</dd></div>
      <div><dt>Both available</dt><dd>{totals.bothAvailable.toLocaleString()}</dd></div>
      <div><dt>Unchecked names</dt><dd>{totals.uncheckedNames.toLocaleString()}</dd></div>
    </dl>}
    <form className="hunter-filters hunter-keyword-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setQuery(draft.trim()); }}>
      <label>English or German keyword<input type="search" value={draft} maxLength={100} onChange={(event) => setDraft(event.target.value)} /></label>
      <button className="mini" type="submit">Search</button>
      <label>Count words in<select value={language} onChange={(event) => { setPage(1); onLanguageChange(event.target.value); }}>
        <option value="english">English</option><option value="german">German</option>
      </select></label>
      <label>Availability<select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}>
        <option value="all">All pairs</option>
        <option value="either">Either name available</option><option value="both">Both names available</option>
        <option value="english">English name available</option><option value="german">German name available</option>
        <option value="unchecked">Has an unchecked name</option>
      </select></label>
    </form>
    {error && <p className="notice error" role="alert">{error} <button type="button" className="mini" onClick={refresh}>Retry</button></p>}
    {loading && !data && <p className="empty" role="status">Loading keyword domains…</p>}
    {checkError && <p className="notice error" role="alert">{checkError}</p>}
    {(checking || message) && <p className="hunter-note" role="status">{checking ? `Checking ${checking}…` : message}</p>}
    {data?.filteredTotal === 0 && <p className="empty">No keyword pairs match these filters.</p>}
    {data?.items.length > 0 && <>
      <div className="hunter-table"><table aria-label="English and German keyword domains">
        <thead><tr><th scope="col">English .ch</th><th scope="col">German .ch</th><th scope="col">Keyword source</th></tr></thead>
        <tbody>{data.items.map(({ english, german, source }) => <tr key={`${english.domain}-${german.domain}`}>
          <KeywordName name={english} checking={checking} onCheck={checkDomain} />
          <KeywordName name={german} checking={checking} onCheck={checkDomain} />
          <td>{source ? <a href={source} target="_blank" rel="noreferrer">{new URL(source).hostname}</a> : "Word combination"}</td>
        </tr>)}</tbody>
      </table></div>
      <nav className="hunter-pages" aria-label="Keyword result pages">
        <span>{data.filteredTotal.toLocaleString()} matching {data.filteredTotal === 1 ? "pair" : "pairs"}</span>
        <button type="button" className="mini" disabled={loading || data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</button>
        <span>Page {data.page} of {pages}</span>
        <button type="button" className="mini" disabled={loading || data.page >= pages} onClick={() => setPage(data.page + 1)}>Next</button>
      </nav>
    </>}
    <details className="hunter-keyword-sources"><summary>Keyword sources and licences</summary>
      <p>We selected English and German terms and normalized them for .ch domains. The catalogue includes these sources.</p>
      <ul>
        <li><a href="https://ted.europa.eu/en/simap/cpv">Common Procurement Vocabulary 2008</a>, European Union</li>
        <li><a href="https://zbw.eu/stw/version/9.22/about.en.html">STW Thesaurus for Economics 9.22</a>, ZBW – Leibniz Information Centre for Economics (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)</li>
        <li><a href="https://github.com/Shopify/product-taxonomy/releases/tag/v2026-11">Standard Product Taxonomy</a>, Shopify (<a href="https://github.com/Shopify/product-taxonomy/blob/v2026-11/LICENSE">MIT</a>)</li>
      </ul>
    </details>
  </section>;
}
