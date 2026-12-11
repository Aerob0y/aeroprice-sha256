/**
 * Send the model to the engine worker whenever it changes. Each node's result is shown as soon as it arrives;
 * messages from runs that a newer edit has overtaken are ignored (the worker also stops those runs).
 * `runMixes` asks the same worker for mixed runs (ENG-019) on the current model.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RunMix } from "../contracts/run.js";
import type { ModelState } from "../contracts/state.js";
import { applyMessage, currentResult, emptyView, type MixesMessage, type WorkerMessage, type WorkerRequest } from "./engineHost.js";

/** Ask for mixed runs on one channel; resolves with the worker's answer (cancelled when a newer request overtook it). */
export type RunMixes = (channel: string, mixes: RunMix[], nodes: string[]) => Promise<MixesMessage>;

export function useEngine(model: ModelState) {
  const worker = useRef<Worker | null>(null);
  const latest = useRef(0);
  const mixId = useRef(0);
  const waiting = useRef(new Map<number, (m: MixesMessage) => void>());
  const [view, setView] = useState(emptyView);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev: MessageEvent<WorkerMessage>) => {
      const msg = ev.data;
      if (msg.type === "mixes") {
        waiting.current.get(msg.id)?.(msg);
        waiting.current.delete(msg.id);
        return;
      }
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

  // A new function for each model, so a view that asks for mixes asks again when the model changes.
  const runMixes = useCallback<RunMixes>(
    (channel, mixes, nodes) =>
      new Promise((resolve) => {
        const id = ++mixId.current;
        if (!worker.current) return resolve({ type: "mixes", id, channel, runs: [], ms: 0, error: "The engine has not started yet" });
        waiting.current.set(id, resolve);
        const req: WorkerRequest = { type: "mix", id, channel, model, mixes, nodes };
        worker.current?.postMessage(req);
      }),
    [model],
  );

  const result = useMemo(() => currentResult(view), [view]);
  return { result, busy, runMixes };
}
