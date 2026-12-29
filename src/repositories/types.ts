import type {
  HireRecord,
  PersistedDataset,
  SalesSnapshot,
  SnapshotSummary,
  StructureSnapshot,
} from '../types/domain.ts';

export interface SfuRepository {
  loadDataset(): Promise<PersistedDataset | null>;
  saveDataset(dataset: PersistedDataset): Promise<void>;
  clearDataset(): Promise<void>;
  listStructureMonths(): Promise<SnapshotSummary[]>;
  listSalesMonths(): Promise<SnapshotSummary[]>;
  getStructureSnapshot(month: string): Promise<StructureSnapshot | null>;
  getSalesSnapshot(month: string): Promise<SalesSnapshot | null>;
  saveStructureSnapshot(snapshot: StructureSnapshot): Promise<void>;
  saveSalesSnapshot(snapshot: SalesSnapshot): Promise<void>;
  deleteStructureSnapshot(month: string): Promise<void>;
  deleteSalesSnapshot(month: string): Promise<void>;
  clearAllSnapshots(): Promise<void>;
  listHires(): Promise<HireRecord[]>;
  upsertHire(hire: HireRecord): Promise<void>;
  deleteHire(positionUsername: string): Promise<void>;
  bulkUpsertHires(hires: HireRecord[]): Promise<void>;
  replaceAllHires(hires: HireRecord[]): Promise<void>;
}
