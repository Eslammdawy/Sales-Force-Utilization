export type OrgLevel = 'BUM' | 'LM' | 'AM' | 'DM' | 'Rep';

export type GaugeStatus = 'red' | 'amber' | 'green';

export type SalesMatchRule =
  | 'position'
  | 'salesAdded'
  | 'emp1Code'
  | 'emp1Username'
  | 'emp1Name';

export interface AllocationRow {
  positionId: string;
  position?: string;
  brickId: string;
  brick: string;
  line: string;
  share: number;
  date: string;
  hiringDate: string;
  emp1Code: string;
  emp1Name: string;
  emp1Username: string;
  emp2Name: string;
  emp2Username: string;
  emp3Name: string;
  emp3Username: string;
  emp4Name: string;
  emp4Username: string;
  emp5Name: string;
  emp5Username: string;
}

export interface SalesRow {
  l1Name: string;
  l2Name: string;
  l3Name: string;
  l4Name: string;
  l5Name?: string;
  l1PosName?: string;
  l2PosName?: string;
  employeeCode: string;
  lineName: string;
  brandName: string;
  itemName: string;
  targetValue: number;
  salesValue: number;
  lastYearValue: number;
  date: string;
}

export interface BrickAllocation {
  line: string;
  brickId: string;
  brick: string;
  share: number;
}

export interface OrgPositionNode {
  id: string; // normalized username (lowercase trimmed)
  username: string; // original trimmed username
  level: OrgLevel;
  displayName: string; // original trimmed name from file
  ffDisplayName?: string;
  salesDisplayName?: string;
  source?: 'allocation' | 'sales';
  position?: string;
  isFileVacant: boolean;
  parentId: string | null;
  childIds: string[];
  lines: string[]; // distinct FFAllocation.Line values
  // Rep-specific fields
  emp1Code?: string;
  positionId?: string;
  hiringDate?: string;
  bricks: BrickAllocation[];
}

export interface HireRecord {
  positionUsername: string; // normalized lowercase trimmed key
  level: OrgLevel;
  employeeName: string;
  hiringDate: string; // YYYY-MM-DD or YYYYMMDD
  salaryEgp: number;
  yearsOfExperience: number;
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
  overrideAcceptedForMonth?: string;
}

export type HireConflictKind = 'filled_in_file' | 'missing_from_file';

export interface HireConflict {
  positionUsername: string;
  kind: HireConflictKind;
  hire: HireRecord;
  fileEmployeeName?: string;
  fileLevel?: OrgLevel;
}

export interface BrandAchievement {
  brandName: string;
  targetValue: number;
  salesValue: number;
  lastYearValue: number;
  achievementPct: number | null;
}

export interface ComputedNodeMetrics {
  id: string;
  level: OrgLevel;
  displayName: string;
  originalName: string;
  isVacant: boolean;
  isNewHire: boolean;
  hire?: HireRecord;
  lines: string[]; // filtered lines covered by this node
  targetValue: number;
  salesValue: number;
  lastYearValue: number;
  achievementPct: number | null;
  achievementStatus: 'red' | 'green' | null;
  totalRepsBelow: number;
  vacantRepsBelow: number;
  totalPositionsBelow: number;
  vacantPositionsBelow: number;
  brandAchievements: BrandAchievement[];
}

export interface LevelUtilizationMetric {
  level: OrgLevel;
  total: number;
  active: number;
  vacant: number;
  utilizationPct: number | null;
  vacancyPct: number | null;
  status: GaugeStatus | null;
}

export interface SharedLineBrickIssue {
  line: string;
  brickId: string;
  brick: string;
  positions: Array<{ positionUsername: string; displayName: string; share: number }>;
  shareSum: number;
  sumsTo100: boolean;
}

export interface UnmatchedL4Summary {
  groupName: string;
  rowCount: number;
  targetValue: number;
  salesValue: number;
  lastYearValue: number;
}

export interface RepNoSalesEntry {
  positionUsername: string;
  displayName: string;
  emp1Code: string;
  lines: string[];
  isFileVacant: boolean;
}

export interface MatchCounts {
  position: number;
  salesAdded: number;
  emp1Code: number;
  emp1Username: number;
  emp1Name: number;
  unmatched: number;
}

export interface DataQualityReport {
  allocationMonth: string | null;
  salesMonth: string | null;
  monthMismatch: boolean;
  rawAllocationRowCount: number;
  droppedEmptyEmp5Count: number;
  droppedExcludedBumCounts: Record<string, number>;
  keptAllocationRowCount: number;
  totalSalesRowCount: number;
  matchCounts: MatchCounts;
  totalTargetValue: number;
  matchedTargetValue: number;
  unmatchedTargetValue: number;
  matchedTargetPct: number | null;
  totalSalesValue: number;
  matchedSalesValue: number;
  unmatchedSalesValue: number;
  matchedSalesPct: number | null;
  negativeSalesRowCount: number;
  negativeSalesTotal: number;
  unmatchedSalesRows: SalesRow[];
  unmatchedByL4: UnmatchedL4Summary[];
  repsWithNoSales: RepNoSalesEntry[];
  sharedLineBricks: SharedLineBrickIssue[];
  zeroShareRowsCount: number;
  allocationOnlyLines: string[];
  salesOnlyLines: string[];
}

export interface ParseFFResult {
  rows: AllocationRow[];
  allocationMonth: string | null;
  rawRowCount: number;
  droppedEmptyEmp5Count: number;
  droppedExcludedBumCounts: Record<string, number>;
  dmUsernameByPosition?: Record<string, string>;
}

export interface ParseSalesResult {
  rows: SalesRow[];
  salesMonth: string | null;
  rawRowCount: number;
}

export interface ParsedDataset {
  id: string;
  allocationFileName: string;
  salesFileName: string | null;
  loadedAt: string;
  positionsById: Record<string, OrgPositionNode>;
  rootIds: string[]; // BUM ids
  availableLines: string[];
  salesByRepId: Record<string, SalesRow[]>;
  dataQuality: DataQualityReport;
}

export interface PersistedDataset {
  id: 'current';
  allocationFileName: string;
  salesFileName: string | null;
  loadedAt: string;
  ffResult: ParseFFResult;
  salesResult: ParseSalesResult | null;
}

export interface StructureSnapshot {
  month: string;
  fileName: string;
  loadedAt: string;
  ffResult: ParseFFResult;
}

export interface SalesSnapshot {
  month: string;
  fileName: string;
  loadedAt: string;
  salesResult: ParseSalesResult;
}

export interface SnapshotSummary {
  month: string;
  fileName: string;
  loadedAt: string;
  rowCount: number;
}

export type SalesPairingMode = 'exact' | 'fallback' | 'override' | 'none';

export interface ResolvedMonthPair {
  activeStructureMonth: string | null;
  activeSalesMonth: string | null;
  salesPairingMode: SalesPairingMode;
  isLatestStructureMonth: boolean;
  monthMismatch: boolean;
}
