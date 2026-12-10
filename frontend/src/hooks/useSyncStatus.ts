import { useCallback, useEffect, useState } from "react";
import { pendingCount } from "../lib/offline";
import { flushOutbox } from "../lib/sync";
import { startAutoSync } from "../lib/sync";

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

export function usePendingSync() {
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => setPending(await pendingCount()), []);

  useEffect(() => {
    void refresh();
    const stop = startAutoSync(() => void refresh());
    const timer = window.setInterval(refresh, 8000);
    return () => {
      stop();
      window.clearInterval(timer);
    };
  }, [refresh]);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    try {
      await flushOutbox();
      await refresh();
    } finally {
      setSyncing(false);
    }
  }, [refresh]);

  return { pending, syncing, syncNow, refresh };
}
