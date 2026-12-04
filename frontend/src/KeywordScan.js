import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api/client";

const endpoint = "/domain-hunter/keyword-scan";
const labels = { idle: "Scan all domains", paused: "Resume scan", running: "Pause scan", completed: "Scan all domains again" };
const number = (n) => n.toLocaleString();

export default function KeywordScan({ onProgress }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const previous = useRef(null);
  const action = useRef(null);
  const accept = useCallback((next) => {
    const last = previous.current;
    if (last && (last.processed !== next.processed || last.startedAt !== next.startedAt || last.state !== next.state)) onProgress();
    previous.current = next;
    setStatus(next);
  }, [onProgress]);

  useEffect(() => {
    if (busy) return;
    const request = new AbortController();
    let timer;
    async function poll() {
      try {
        const result = await api(endpoint, { signal: request.signal });
        if (request.signal.aborted || action.current) return;
        accept(result);
        setLoadError("");
      } catch (error) {
        if (!request.signal.aborted) setLoadError(error.message);
      }
      if (!request.signal.aborted) timer = setTimeout(poll, previous.current?.state === "running" ? 5000 : 15000);
    }
    poll();
    return () => { clearTimeout(timer); request.abort(); };
  }, [accept, busy]);
  useEffect(() => () => action.current?.abort(), []);

  async function changeScan() {
    if (action.current || !status) return;
    const request = new AbortController();
    action.current = request;
    setBusy(true);
    setActionError("");
    try {
      const result = await api(status.state === "running" ? endpoint + "/pause" : endpoint, { method: "POST", signal: request.signal });
      if (!request.signal.aborted) accept(result);
    } catch (error) {
      if (!request.signal.aborted) setActionError(error.message);
    } finally {
      action.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <section className="hunter-keyword-scan" aria-label="Full catalogue scan">
    <div className="hunter-scan-start">
      <button type="button" className={status?.state === "running" ? "mini" : "primary"} disabled={!status || busy} onClick={changeScan}>
        {labels[status?.state] || "Scan all domains"}
      </button>
      <span>Checks English and German names in both word lists. You can close this page while the scan runs.</span>
    </div>
    {status && <div className="hunter-scan-status">
      {status.state === "idle" ? <span>{number(status.total)} distinct .ch names</span> : <>
        <p><strong>{{ running: "Scanning", paused: "Paused", completed: "Scan complete" }[status.state]}</strong>
          {" · "}{number(status.processed)} of {number(status.total)} names processed</p>
        <progress aria-label="Catalogue scan progress" value={status.processed} max={status.total || 1} />
        <p>{number(status.available)} available · {number(status.unavailable)} unavailable · {number(status.unknown)} unresolved</p>
        {status.message && <p role="status">{status.message}
          {status.state === "running" && status.nextCheckAt && <> Next attempt <time dateTime={status.nextCheckAt}>{new Date(status.nextCheckAt).toLocaleString()}</time>.</>}
        </p>}
      </>}
    </div>}
    {(actionError || loadError) && <p className="notice error" role="alert">{actionError || loadError}</p>}
  </section>;
}
