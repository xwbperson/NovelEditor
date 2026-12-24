import { useLayoutEffect, useEffect, useRef } from 'react';

// Keep one IPC subscription while the active editor or form changes.
export function useCloseGuard(enabled: boolean, flush: () => Promise<void>, onFailure: (error: unknown) => void) {
  const latest = useRef({ flush, onFailure });
  useLayoutEffect(() => {
    latest.current = { flush, onFailure };
  });
  useEffect(() => {
    if (!enabled) return;
    const app = window.novelWorkshop.app;
    return app.onCloseRequest(async () => {
      let heartbeat: number | undefined;
      try {
        await app.closeWorking();
        heartbeat = window.setInterval(() => void app.closeWorking(), 1000);
        await latest.current.flush();
        await app.closeReady();
      } catch (error) {
        await app.closeCancelled();
        latest.current.onFailure(error);
      } finally {
        window.clearInterval(heartbeat);
      }
    });
  }, [enabled]);
}
