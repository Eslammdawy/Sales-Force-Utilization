import { getApiUrl } from './accessKey.ts';

export type AccessRole = 'owner' | 'viewer';

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'NOT_FOUND'
  | 'SERVER_ERROR'
  | 'TIMEOUT'
  | 'NETWORK_ERROR';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly field?: string;
  readonly current?: unknown;
  readonly isTimeout: boolean;
  readonly isNetworkError: boolean;

  constructor(
    code: ApiErrorCode,
    message: string,
    opts?: { field?: string; current?: unknown; isTimeout?: boolean; isNetworkError?: boolean },
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.field = opts?.field;
    this.current = opts?.current;
    this.isTimeout = Boolean(opts?.isTimeout);
    this.isNetworkError = Boolean(opts?.isNetworkError);
  }
}

export interface VersionResponse {
  version: string;
  allocationMonth: string | null;
  salesMonth: string | null;
  role: AccessRole;
  serverTime: string;
}

export interface SnapshotModifiedResponse {
  notModified?: false;
  version: string;
  source: 'cache' | 'drive' | 'build';
  encoding: 'gzip+base64';
  payload: string;
  jsonBytes: number;
  gzipBytes: number;
  buildMs?: number;
}

export interface SnapshotNotModifiedResponse {
  notModified: true;
  version: string;
}

export type SnapshotResponse = SnapshotModifiedResponse | SnapshotNotModifiedResponse;

export interface RemoteHireRow {
  hireId: string;
  positionUsername: string;
  level: 'Rep' | 'DM';
  employeeName: string;
  sheetName: string;
  hiringDate: string;
  yearsOfExperience: number;
  status: 'active' | 'removed' | 'closed';
  createdAt: string;
  updatedAt: string;
  structureMonth?: string;
  // Owner only
  salaryEGP?: number;
  previousName?: string | number | '';
  previousHiringDate?: string | number | '';
  previousOwnName?: string | number | '';
  previousOwnHiringDate?: string | number | '';
  writtenHiringDate?: string | number;
}

export interface HiresResponse {
  hires: RemoteHireRow[];
}

export interface SaveHireRequest {
  positionUsername: string;
  level: 'Rep' | 'DM';
  expectedCurrentName: string;
  newName: string;
  hiringDate: string;
  salary: number;
  yearsOfExperience: number;
}

export interface SaveHireResponse {
  hire: RemoteHireRow;
  previousVersion?: string;
  version: string;
  cacheRebuilt: boolean;
  rowsWritten: number;
  writtenHiringDateText?: string;
}

export interface RemoveHireResponse {
  hire: RemoteHireRow;
  previousVersion?: string;
  version: string;
  cacheRebuilt: boolean;
  restoredNameText?: string;
  restoredHiringDateText?: string;
  restoredOwnNameText?: string;
  restoredOwnHiringDateText?: string;
}

export interface CloseHireResponse {
  hire: RemoteHireRow;
  version: string;
}

const TIMEOUTS_MS = {
  version: 15_000,
  snapshot: 90_000,
  hires: 30_000,
  saveHire: 90_000,
  removeHire: 90_000,
  closeHire: 45_000,
} as const;

type ApiAction = keyof typeof TIMEOUTS_MS;

async function callApi<T>(
  action: ApiAction,
  key: string,
  params?: Record<string, unknown>,
  urlOverride?: string,
): Promise<T> {
  const url = urlOverride ?? getApiUrl();
  if (!url) {
    throw new ApiError('NETWORK_ERROR', 'Google Sheets API URL is not configured.', {
      isNetworkError: true,
    });
  }

  const timeoutMs = TIMEOUTS_MS[action];
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        // text/plain avoids a CORS preflight on Apps Script web apps
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({ action, key, ...params }),
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new ApiError(
        'SERVER_ERROR',
        `Server returned HTTP ${response.status} for ${action}.`,
      );
    }

    const json = (await response.json()) as
      | { ok: true; data: T }
      | { ok: false; error: { code: ApiErrorCode; message: string; field?: string; current?: unknown } };

    if (!json || typeof json !== 'object' || !('ok' in json)) {
      throw new ApiError('SERVER_ERROR', 'Invalid response envelope from server.');
    }

    if (!json.ok) {
      throw new ApiError(json.error.code, json.error.message, {
        field: json.error.field,
        current: json.error.current,
      });
    }

    return json.data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        'TIMEOUT',
        `Request "${action}" timed out after ${Math.round(timeoutMs / 1000)}s.`,
        { isTimeout: true },
      );
    }
    if (err instanceof TypeError) {
      throw new ApiError(
        'NETWORK_ERROR',
        'Could not reach Google Sheets backend. Check your internet connection.',
        { isNetworkError: true },
      );
    }
    throw new ApiError(
      'SERVER_ERROR',
      err instanceof Error ? err.message : 'Unexpected request failure.',
    );
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export const sheetsApi = {
  version: (key: string, urlOverride?: string) =>
    callApi<VersionResponse>('version', key, undefined, urlOverride),

  snapshot: (key: string, knownVersion?: string | null, urlOverride?: string) =>
    callApi<SnapshotResponse>(
      'snapshot',
      key,
      knownVersion ? { knownVersion } : undefined,
      urlOverride,
    ),

  hires: (key: string, urlOverride?: string) =>
    callApi<HiresResponse>('hires', key, undefined, urlOverride),

  saveHire: (key: string, req: SaveHireRequest, urlOverride?: string) =>
    callApi<SaveHireResponse>(
      'saveHire',
      key,
      { ...req },
      urlOverride,
    ),

  removeHire: (key: string, hireId: string, urlOverride?: string) =>
    callApi<RemoveHireResponse>('removeHire', key, { hireId }, urlOverride),

  closeHire: (key: string, hireId: string, urlOverride?: string) =>
    callApi<CloseHireResponse>('closeHire', key, { hireId }, urlOverride),
};
