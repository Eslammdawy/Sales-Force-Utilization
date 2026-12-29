import {
  parseFFAllocationBuffer,
  parseSalesBuffer,
} from '../domain/parseExcel.ts';
import type { ParseFFResult, ParseSalesResult } from '../types/domain.ts';

export type WorkerRequest =
  | { id: string; kind: 'parseFF'; buffer: ArrayBuffer }
  | { id: string; kind: 'parseSales'; buffer: ArrayBuffer };

export type WorkerResponse =
  | { id: string; ok: true; kind: 'parseFF'; result: ParseFFResult }
  | { id: string; ok: true; kind: 'parseSales'; result: ParseSalesResult }
  | { id: string; ok: false; error: string };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.kind === 'parseFF') {
      const result = parseFFAllocationBuffer(msg.buffer);
      const response: WorkerResponse = {
        id: msg.id,
        ok: true,
        kind: 'parseFF',
        result,
      };
      self.postMessage(response);
    } else if (msg.kind === 'parseSales') {
      const result = parseSalesBuffer(msg.buffer);
      const response: WorkerResponse = {
        id: msg.id,
        ok: true,
        kind: 'parseSales',
        result,
      };
      self.postMessage(response);
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const response: WorkerResponse = { id: msg.id, ok: false, error };
    self.postMessage(response);
  }
};
