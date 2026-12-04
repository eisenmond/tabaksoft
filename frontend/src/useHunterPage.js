import { useEffect, useState } from "react";
import { api } from "./api/client";

export default function usePage(path, revision = 0) {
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
