import { useEffect, useRef } from 'react';

// Plot and writing controllers mount together. Share only the in-flight version probe.
const probes = new Map<string, Promise<string | undefined>>();
function revision(projectId: string) {
  let request = probes.get(projectId);
  if (!request) {
    request = window.novelWorkshop.project
      .revision(projectId)
      .then((result) => (result.ok ? (result.data ?? undefined) : undefined))
      .catch(() => undefined)
      .finally(() => probes.delete(projectId));
    probes.set(projectId, request);
  }
  return request;
}

export function useRevisionRefresh(
  projectId: string | undefined,
  view: string,
  directoryKey: string,
  refresh: () => void,
  failed: boolean
) {
  const last = useRef<string>();
  useEffect(() => {
    if (!projectId) {
      last.current = undefined;
      return;
    }
    let active = true;
    void revision(projectId).then((stamp) => {
      if (!active) return;
      if (!stamp || last.current !== stamp || failed) {
        last.current = stamp;
        refresh();
      }
    });
    return () => {
      active = false;
    };
  }, [projectId, view, directoryKey, refresh]);
}
