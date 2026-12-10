/**
 * Send the model to the engine worker whenever it changes. Each node's result is shown as soon as it arrives;
 * messages from runs that a newer edit has overtaken are ignored (the worker also stops those runs).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { ModelState } from "../contracts/state.js";
import { applyMessage, currentResult, emptyView, type WorkerMessage, type WorkerRequest } from "./engineHost.js";

export function useEngine(model: ModelState) {
  const worker = useRef<Worker | null>(null);
  const latest = useRef(0);
  const [view, setView] = useState(emptyView);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev: MessageEvent<WorkerMessage>) => {
      const msg = ev.data;
      if (msg.id !== latest.current) return;
      setView((v) => applyMessage(v, msg, latest.current));
      if (msg.type === "done") setBusy(false);
    };
    worker.current = w;
    return () => w.terminate();
  }, []);

  useEffect(() => {
    if (!worker.current) return;
    latest.current += 1;
    setBusy(true);
    const req: WorkerRequest = { id: latest.current, model };
    worker.current.postMessage(req);
  }, [model]);

  const result = useMemo(() => currentResult(view), [view]);
  return { result, busy };
}
