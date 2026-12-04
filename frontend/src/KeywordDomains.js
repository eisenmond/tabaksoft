import { useEffect, useRef, useState } from "react";
import { api } from "./api/client";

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

function matchesAvailability({ english, german }, filter) {
  switch (filter) {
    case "either": return english.available === true || german.available === true;
    case "english": return english.available === true;
    case "german": return german.available === true;
    case "both": return english.available === true && german.available === true;
    case "unchecked": return english.available == null || german.available == null;
    default: return true;
  }
}

export default function KeywordDomains({ items }) {
  const [filter, setFilter] = useState("all");
  const [checks, setChecks] = useState({});
  const [checking, setChecking] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const activeCheck = useRef(null);
  useEffect(() => () => activeCheck.current?.abort(), []);

  async function checkDomain(domain) {
    if (activeCheck.current) return;
    const request = new AbortController();
    activeCheck.current = request;
    setChecking(domain);
    setError("");
    setMessage("");
    try {
      const check = await api("/domain-hunter/check", { method: "POST", body: JSON.stringify({ domain }), signal: request.signal });
      if (request.signal.aborted) return;
      setChecks((previous) => ({ ...previous, [domain]: { checkedAt: check.checkedAt, available: check.available } }));
      setMessage(`${domain} is ${check.available ? "available" : "unavailable"} for registration.`);
    } catch (error) {
      if (!request.signal.aborted) setError(error.message);
    } finally {
      activeCheck.current = null;
      if (!request.signal.aborted) setChecking("");
    }
  }

  const pairs = items.map(({ english, german, source }) => ({
    english: { ...english, ...checks[english.domain] },
    german: { ...german, ...checks[german.domain] },
    source,
  }));
  const englishAvailable = new Set();
  const germanAvailable = new Set();
  const unchecked = new Set();
  for (const { english, german } of pairs) {
    if (english.available === true) englishAvailable.add(english.domain);
    if (german.available === true) germanAvailable.add(german.domain);
    if (english.available == null) unchecked.add(english.domain);
    if (german.available == null) unchecked.add(german.domain);
  }
  const visible = pairs.filter((pair) => matchesAvailability(pair, filter));

  return <>
    <dl className="hunter-summary" aria-label="Keyword availability totals">
      <div><dt>Keyword pairs</dt><dd>{pairs.length}</dd></div>
      <div><dt>English available</dt><dd>{englishAvailable.size}</dd></div>
      <div><dt>German available</dt><dd>{germanAvailable.size}</dd></div>
      <div><dt>Both available</dt><dd>{pairs.filter((pair) => matchesAvailability(pair, "both")).length}</dd></div>
      <div><dt>Unchecked names</dt><dd>{unchecked.size}</dd></div>
    </dl>
    <div className="hunter-filters"><label>Availability<select value={filter} onChange={(event) => setFilter(event.target.value)}>
      <option value="all">All pairs</option>
      <option value="either">Either name available</option><option value="both">Both names available</option>
      <option value="english">English name available</option><option value="german">German name available</option>
      <option value="unchecked">Has an unchecked name</option>
    </select></label></div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {(checking || message) && <p className="hunter-note" role="status">{checking ? `Checking ${checking}…` : message}</p>}
    {!visible.length && <p className="empty">No keyword pairs match this filter.</p>}
    {visible.length > 0 && <div className="hunter-table"><table aria-label="English and German keyword domains">
      <thead><tr><th scope="col">English .ch</th><th scope="col">German .ch</th><th scope="col">Keyword source</th></tr></thead>
      <tbody>{visible.map(({ english, german, source }) => <tr key={`${english.domain}-${german.domain}`}>
        <KeywordName name={english} checking={checking} onCheck={checkDomain} />
        <KeywordName name={german} checking={checking} onCheck={checkDomain} />
        <td>{source && <a href={source} target="_blank" rel="noreferrer">{new URL(source).hostname}</a>}</td>
      </tr>)}</tbody>
    </table></div>}
  </>;
}
