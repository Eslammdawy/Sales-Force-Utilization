import type { ParseFFResult, ParseSalesResult } from '../types/domain.ts';
import type { WorkerRequest, WorkerResponse } from './excelParser.worker.ts';

function runWorker<T>(
  kind: 'parseFF' | 'parseSales',
  file: File,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(
      new URL('./excelParser.worker.ts', import.meta.url),
      { type: 'module' },
    );
    const id = crypto.randomUUID();

    const cleanup = () => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const data = event.data;
      if (data.id !== id) return;
      cleanup();
      if (data.ok) {
        resolve(data.result as T);
      } else {
        reject(new Error(data.error));
      }
    };

    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || 'Excel parser worker failed.'));
    };

    file
      .arrayBuffer()
      .then((buffer) => {
        const request: WorkerRequest = { id, kind, buffer };
        worker.postMessage(request, [buffer]);
      })
      .catch((err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      });
  });
}

export function parseFFInWorker(file: File): Promise<ParseFFResult> {
  return runWorker<ParseFFResult>('parseFF', file);
}

export function parseSalesInWorker(file: File): Promise<ParseSalesResult> {
  return runWorker<ParseSalesResult>('parseSales', file);
}
