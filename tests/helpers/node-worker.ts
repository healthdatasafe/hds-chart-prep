/** The worker entry under node:worker_threads, and its other end as a browser worker looks. */
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import type { WorkerLike } from '../../src/client.ts';
import { handle } from '../../src/worker.ts';

if (!isMainThread && parentPort !== null) {
  const port = parentPort;
  port.on('message', (m) => handle(m, (reply, transfer) => port.postMessage(reply, (transfer ?? []) as ArrayBuffer[])));
}

export interface Counted extends WorkerLike { terminated: () => boolean }

export function nodeWorker (): Counted {
  const w = new Worker(new URL(import.meta.url));
  let over = false;
  const like: Counted = {
    onmessage: null,
    onerror: null,
    postMessage: (m, transfer) => w.postMessage(m, (transfer ?? []) as ArrayBuffer[]),
    terminate: () => { over = true; w.terminate().catch(() => {}); },
    terminated: () => over
  };
  w.on('message', (data) => like.onmessage?.({ data }));
  w.on('error', (e) => like.onerror?.(e));
  return like;
}
