import { useCallback, useEffect, useState } from 'react';

const errorMessage = (error: any) =>
  error?.response?.data?.error || error?.message || 'Unable to load reporting data.';

/**
 * Loads data whenever `key` changes. A response for an older key is ignored, and data from an
 * older key is never returned as if it matched the current one. Pass a null key to stay idle.
 */
export const useReport = <T>(key: string | null, load: () => Promise<T>) => {
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string }>({
    key: null,
  });
  const [attempt, setAttempt] = useState(0);
  const requestKey = key === null ? null : `${attempt}|${key}`;

  useEffect(() => {
    if (requestKey === null) return;
    let cancelled = false;
    load()
      .then(data => {
        if (!cancelled) setState({ key: requestKey, data });
      })
      .catch(error => {
        if (!cancelled) setState({ key: requestKey, error: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
    // `load` is recreated on every render; `key` describes everything it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const current = state.key === requestKey;

  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: requestKey !== null && !current,
    retry,
  };
};
