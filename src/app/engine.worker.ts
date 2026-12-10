/**
 * The engine runs here, in a background thread, so the screen never freezes while the model recalculates.
 * The logic is in `engineHost.ts`; this file only wires it to the worker's messages.
 */
import { createEngineHost, type WorkerMessage, type WorkerRequest } from "./engineHost.js";

export type { WorkerMessage, WorkerRequest, WorkerResponse } from "./engineHost.js";

// A zero-delay yield to the event loop between nodes, so a newer request is received and cancels the run.
// (setTimeout would be clamped to 4 ms per node after a few nested calls.)
const channel = new MessageChannel();
const waiting: Array<() => void> = [];
channel.port1.onmessage = () => waiting.shift()?.();
const pause = () =>
  new Promise<void>((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });

const handle = createEngineHost({ post: (m: WorkerMessage) => self.postMessage(m), pause });

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  void handle(ev.data);
};
