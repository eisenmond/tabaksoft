import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api/client";

const labels = { idle: "Scan all domains", paused: "Resume scan", running: "Pause scan", completed: "Scan all domains again" };
const dictionaryLabels = { ...labels, idle: "Scan German dictionary", completed: "Scan German dictionary again" };
const number = (n) => n.toLocaleString();

export default function KeywordScan({ onProgress, dictionary = false }) {
  const endpoint = dictionary ? "/domain-hunter/german-dictionary/scan" : "/domain-hunter/keyword-scan";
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
    let pending = false;
    const hidden = () => dictionary && document.hidden;
    async function poll() {
      if (pending || hidden()) return;
      pending = true;
      const started = Date.now();
      try {
        const result = await api(endpoint, { signal: request.signal });
        if (request.signal.aborted || action.current) return;
        accept(result);
        setLoadError("");
      } catch (error) {
        if (!request.signal.aborted) setLoadError(error.message);
      } finally {
        pending = false;
      }
      if (request.signal.aborted || hidden()) return;
      let delay = 15000;
      if (previous.current?.state === "running") {
        delay = dictionary ? Math.max(0, 1000 - (Date.now() - started)) : 5000;
      }
      timer = setTimeout(poll, delay);
    }
    function visibilityChanged() {
      clearTimeout(timer);
      if (!hidden()) poll();
    }
    if (dictionary) document.addEventListener("visibilitychange", visibilityChanged);
    poll();
    return () => {
      clearTimeout(timer);
      request.abort();
      if (dictionary) document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [accept, busy, dictionary, endpoint]);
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

  const buttonText = (dictionary ? dictionaryLabels : labels)[status?.state || "idle"];

  return <section className="hunter-keyword-scan" aria-label={dictionary ? "German dictionary scan" : "Full catalogue scan"}>
    <div className="hunter-scan-start">
      <button type="button" className={status?.state === "running" ? "mini" : "primary"} disabled={!status || busy} onClick={changeScan}>
        {buttonText}
      </button>
      <span>{dictionary ? "Checks every dictionary name with the .ch registry." : "Checks English and German names in both keyword lists."} The dictionary and keyword scans share the registry rate limit. You can close this page while the scan runs.</span>
    </div>
    {status && <div className="hunter-scan-status">
      {status.state === "idle" ? <span>{number(status.total)} distinct .ch names</span> : <>
        <p><strong>{{ running: "Scanning", paused: "Paused", completed: "Scan complete" }[status.state]}</strong>
          {" · "}{number(status.processed)} of {number(status.total)} names processed</p>
        <progress aria-label={dictionary ? "Dictionary scan progress" : "Catalogue scan progress"} value={status.processed} max={status.total || 1} />
        {status.message && <p role="status">{status.message}
          {status.state === "running" && status.nextCheckAt && <> Next attempt <time dateTime={status.nextCheckAt}>{new Date(status.nextCheckAt).toLocaleString()}</time>.</>}
        </p>}
      </>}
      {(dictionary || status.state !== "idle") && <p>{number(status.available)} available · {number(status.unavailable)} unavailable · {number(status.unknown)} unresolved{dictionary && <> · {number(status.total - status.processed)} pending</>}</p>}
      {dictionary && status.startedAt && <p>Started <time dateTime={status.startedAt}>{new Date(status.startedAt).toLocaleString()}</time>
        {status.updatedAt && <> · Updated <time dateTime={status.updatedAt}>{new Date(status.updatedAt).toLocaleString()}</time></>}</p>}
    </div>}
    {(actionError || loadError) && <p className="notice error" role="alert">{actionError || loadError}</p>}
  </section>;
}
