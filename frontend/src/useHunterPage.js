import { useEffect, useRef, useState } from "react";
import { api } from "./api/client";

export default function usePage(path, revision = 0) {
  const [request, setRequest] = useState(null);
  const reload = useRef(null);
  const lastRevision = useRef(revision);

  useEffect(() => {
    const abort = new AbortController();
    let pending = false;
    let queued = false;
    async function refresh() {
      if (pending) {
        queued = true;
        return;
      }
      pending = true;
      do {
        queued = false;
        setRequest(previous => previous?.path === path
          ? { ...previous, error: undefined, loading: true } : { path, loading: true });
        try {
          const data = await api(path, { signal: abort.signal });
          if (!abort.signal.aborted) setRequest({ path, data });
        } catch (error) {
          if (!abort.signal.aborted) setRequest(previous => ({ ...previous, path, loading: false, error: error.message }));
        }
      } while (queued && !abort.signal.aborted);
      pending = false;
    }
    reload.current = refresh;
    refresh();
    return () => {
      reload.current = null;
      abort.abort();
    };
  }, [path]);

  useEffect(() => {
    if (lastRevision.current !== revision) {
      lastRevision.current = revision;
      reload.current?.();
    }
  }, [revision]);

  return request?.path === path ? request : { loading: true };
}
