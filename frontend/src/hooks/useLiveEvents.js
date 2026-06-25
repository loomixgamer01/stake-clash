// Subscribe to live SSE events through the global LiveEventsProvider.
import { useEffect, useRef } from "react";
import { useLiveEventsSubscribe } from "../contexts/LiveEventsContext";

export default function useLiveEvents(onEvent, enabled = true) {
  const subscribe = useLiveEventsSubscribe();
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return undefined;
    return subscribe((ev) => cbRef.current?.(ev));
  }, [subscribe, enabled]);
}
