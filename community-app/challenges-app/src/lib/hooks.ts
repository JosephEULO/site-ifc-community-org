import { useCallback, useEffect, useState } from 'react';
import { api, onDataChange } from '../api/client';

// Loads an API path and reloads it whenever anything changes data (any POST) or the viewer changes.
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<any>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick(t => t + 1), []);
  useEffect(() => onDataChange(reload), [reload]);
  useEffect(() => {
    if (!path) { setData(null); return; }
    let live = true;
    api<T>(path).then(d => { if (live) { setData(d); setError(null); } }).catch(e => { if (live) { setError(e); setData(null); } });
    return () => { live = false; };
  }, [path, tick]);
  return { data, error, reload, loading: !data && !error && !!path };
}

export function useNow(stepMs = 1000, source: () => number = Date.now) {
  const [now, setNow] = useState(source());
  useEffect(() => { const t = setInterval(() => setNow(source()), stepMs); return () => clearInterval(t); }, [stepMs, source]);
  return now;
}
