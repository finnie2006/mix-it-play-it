import { useEffect, useState } from 'react';

/** The updater's state, kept current (null outside the desktop app). */
export const useUpdateState = (): UpdateState | null => {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const api = window.electronAPI?.updater;
    if (!api) return;
    let current = true;
    void api.getState().then(s => {
      if (current) setState(s);
    });
    const stop = api.onState(setState);
    return () => {
      current = false;
      stop();
    };
  }, []);
  return state;
};
