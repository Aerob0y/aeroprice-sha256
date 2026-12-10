/** Send the model to the engine worker whenever it changes; keep only the latest answer. */
import { useEffect, useRef, useState } from "react";
import type { ModelState } from "../contracts/state.js";
import type { WorkerRequest, WorkerResponse } from "./engine.worker.js";

export function useEngine(model: ModelState) {
  const worker = useRef<Worker | null>(null);
  const latest = useRef(0);
  const [result, setResult] = useState<WorkerResponse | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      if (ev.data.id !== latest.current) return; // an older run finished after a newer edit: ignore it
      setResult(ev.data);
      setBusy(false);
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

  return { result, busy };
}
