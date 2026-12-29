import Dexie, { type Table } from 'dexie';
import { normalizeKey } from '../domain/buildOrgAndJoin.ts';
import type {
  HireRecord,
  ParseFFResult,
  ParseSalesResult,
  PersistedDataset,
  SalesSnapshot,
  SnapshotSummary,
  StructureSnapshot,
} from '../types/domain.ts';
import type { DmOwnEntry } from '../remote/snapshotCodec.ts';
import type { SfuRepository } from './types.ts';

/** Latest synced Google Sheets snapshot cached offline. NEVER holds salaries or hires. */
export interface LiveCacheRecord {
  id: 'current';
  version: string;
  allocationMonth: string | null;
  salesMonth: string | null;
  syncedAt: string;
  ffResult: ParseFFResult;
  salesResult: ParseSalesResult | null;
  dmOwn: Record<string, DmOwnEntry>;
}

class SfuDatabase extends Dexie {
  datasets!: Table<PersistedDataset, 'current'>;
  structureSnapshots!: Table<StructureSnapshot, string>;
  salesSnapshots!: Table<SalesSnapshot, string>;
  hires!: Table<HireRecord, string>;
  liveCache!: Table<LiveCacheRecord, 'current'>;

  constructor() {
    super('sfu_db');
    this.version(1).stores({
      datasets: 'id',
      hires: 'positionUsername, level, archived',
    });
    this.version(2).stores({
      datasets: 'id',
      structureSnapshots: 'month',
      salesSnapshots: 'month',
      hires: 'positionUsername, level, archived',
    });
    this.version(3).stores({
      datasets: 'id',
      structureSnapshots: 'month',
      salesSnapshots: 'month',
      hires: 'positionUsername, level, archived',
      liveCache: 'id',
    });
  }
}

export class DexieSfuRepository implements SfuRepository {
  private readonly db: SfuDatabase;

  constructor() {
    this.db = new SfuDatabase();
  }

  async loadDataset(): Promise<PersistedDataset | null> {
    const found = await this.db.datasets.get('current');
    return found ?? null;
  }

  async saveDataset(dataset: PersistedDataset): Promise<void> {
    await this.db.datasets.put({ ...dataset, id: 'current' });
  }

  async clearDataset(): Promise<void> {
    await this.db.datasets.delete('current');
  }

  async listStructureMonths(): Promise<SnapshotSummary[]> {
    const rows = await this.db.structureSnapshots.toArray();
    return rows
      .map((s) => ({
        month: s.month,
        fileName: s.fileName,
        loadedAt: s.loadedAt,
        rowCount: s.ffResult.rows.length,
      }))
      .sort((a, b) => b.month.localeCompare(a.month));
  }

  async listSalesMonths(): Promise<SnapshotSummary[]> {
    const rows = await this.db.salesSnapshots.toArray();
    return rows
      .map((s) => ({
        month: s.month,
        fileName: s.fileName,
        loadedAt: s.loadedAt,
        rowCount: s.salesResult.rows.length,
      }))
      .sort((a, b) => b.month.localeCompare(a.month));
  }

  async getStructureSnapshot(month: string): Promise<StructureSnapshot | null> {
    const found = await this.db.structureSnapshots.get(month.trim());
    return found ?? null;
  }

  async getSalesSnapshot(month: string): Promise<SalesSnapshot | null> {
    const found = await this.db.salesSnapshots.get(month.trim());
    return found ?? null;
  }

  async saveStructureSnapshot(snapshot: StructureSnapshot): Promise<void> {
    await this.db.structureSnapshots.put({
      ...snapshot,
      month: snapshot.month.trim(),
    });
  }

  async saveSalesSnapshot(snapshot: SalesSnapshot): Promise<void> {
    await this.db.salesSnapshots.put({
      ...snapshot,
      month: snapshot.month.trim(),
    });
  }

  async deleteStructureSnapshot(month: string): Promise<void> {
    await this.db.structureSnapshots.delete(month.trim());
  }

  async deleteSalesSnapshot(month: string): Promise<void> {
    await this.db.salesSnapshots.delete(month.trim());
  }

  async clearAllSnapshots(): Promise<void> {
    await this.db.transaction(
      'rw',
      this.db.structureSnapshots,
      this.db.salesSnapshots,
      this.db.datasets,
      async () => {
        await this.db.structureSnapshots.clear();
        await this.db.salesSnapshots.clear();
        await this.db.datasets.clear();
      },
    );
  }

  async listHires(): Promise<HireRecord[]> {
    return this.db.hires.toArray();
  }

  async upsertHire(hire: HireRecord): Promise<void> {
    await this.db.hires.put({
      ...hire,
      positionUsername: normalizeKey(hire.positionUsername),
    });
  }

  async deleteHire(positionUsername: string): Promise<void> {
    await this.db.hires.delete(normalizeKey(positionUsername));
  }

  async bulkUpsertHires(hires: HireRecord[]): Promise<void> {
    const normalized = hires.map((h) => ({
      ...h,
      positionUsername: normalizeKey(h.positionUsername),
    }));
    await this.db.hires.bulkPut(normalized);
  }

  async replaceAllHires(hires: HireRecord[]): Promise<void> {
    const normalized = hires.map((h) => ({
      ...h,
      positionUsername: normalizeKey(h.positionUsername),
    }));
    await this.db.transaction('rw', this.db.hires, async () => {
      await this.db.hires.clear();
      if (normalized.length > 0) {
        await this.db.hires.bulkPut(normalized);
      }
    });
  }

  async getLiveCache(): Promise<LiveCacheRecord | null> {
    const found = await this.db.liveCache.get('current');
    return found ?? null;
  }

  async saveLiveCache(record: Omit<LiveCacheRecord, 'id'>): Promise<void> {
    await this.db.liveCache.put({ ...record, id: 'current' });
  }

  async clearLiveCache(): Promise<void> {
    await this.db.liveCache.delete('current');
  }
}

export const sfuRepository = new DexieSfuRepository();
