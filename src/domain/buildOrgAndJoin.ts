import {
  EXCLUDED_LINES,
  IGNORED_EMPLOYEE_NAME_PATTERN,
  VACANT_PATTERN,
} from '../config/sfuConfig.ts';
import type {
  BrickAllocation,
  DataQualityReport,
  MatchCounts,
  OrgLevel,
  OrgPositionNode,
  ParsedDataset,
  ParseFFResult,
  ParseSalesResult,
  RepNoSalesEntry,
  SalesRow,
  SharedLineBrickIssue,
  UnmatchedL4Summary,
} from '../types/domain.ts';

export function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

export function isVacantName(name: string): boolean {
  return VACANT_PATTERN.test(name.trim());
}

const EXCLUDED_LINE_SET = new Set<string>(EXCLUDED_LINES);

function isExcludedLine(line: string): boolean {
  return EXCLUDED_LINE_SET.has(normalizeKey(line));
}

function isIgnoredEmployeeName(name: string): boolean {
  return IGNORED_EMPLOYEE_NAME_PATTERN.test(name);
}

interface MutableNode {
  id: string;
  username: string;
  level: OrgLevel;
  displayName: string;
  isFileVacant: boolean;
  parentId: string | null;
  childIdSet: Set<string>;
  lineSet: Set<string>;
  emp1Code?: string;
  positionId?: string;
  hiringDate?: string;
  bricks: BrickAllocation[];
}

export function buildOrgDataset(
  ffResult: ParseFFResult,
  salesResult: ParseSalesResult | null,
  options?: {
    allocationFileName?: string;
    salesFileName?: string | null;
    loadedAt?: string;
  },
): ParsedDataset {
  const nodeMap = new Map<string, MutableNode>();
  const allAllocationLines = new Set<string>();
  const lineBrickMap = new Map<
    string,
    {
      line: string;
      brickId: string;
      brick: string;
      positions: Array<{ positionUsername: string; displayName: string; share: number }>;
    }
  >();
  let zeroShareRowsCount = 0;

  const ensureNode = (
    level: OrgLevel,
    rawUsername: string,
    rawName: string,
    parentId: string | null,
    line: string,
  ): MutableNode | null => {
    const id = normalizeKey(rawUsername);
    if (!id) return null;

    let node = nodeMap.get(id);
    if (!node) {
      node = {
        id,
        username: rawUsername.trim(),
        level,
        displayName: rawName.trim(),
        isFileVacant: isVacantName(rawName),
        parentId,
        childIdSet: new Set<string>(),
        lineSet: new Set<string>(),
        bricks: [],
      };
      nodeMap.set(id, node);
    } else if (!node.parentId && parentId) {
      node.parentId = parentId;
    }

    if (line) {
      node.lineSet.add(line);
    }

    if (parentId) {
      const parent = nodeMap.get(parentId);
      if (parent) {
        parent.childIdSet.add(id);
      }
    }

    return node;
  };

  let keptAllocationRowCount = 0;

  for (const row of ffResult.rows) {
    // Defensive filtering so cached/older snapshots immediately respect new rules
    if (isExcludedLine(row.line)) continue;
    if (
      isIgnoredEmployeeName(row.emp1Name) ||
      isIgnoredEmployeeName(row.emp2Name) ||
      isIgnoredEmployeeName(row.emp3Name) ||
      isIgnoredEmployeeName(row.emp4Name) ||
      isIgnoredEmployeeName(row.emp5Name)
    ) {
      continue;
    }

    keptAllocationRowCount++;
    if (row.line) {
      allAllocationLines.add(row.line);
    }
    if (row.share === 0) {
      zeroShareRowsCount++;
    }

    const bum = ensureNode('BUM', row.emp5Username, row.emp5Name, null, row.line);
    const lm = ensureNode(
      'LM',
      row.emp4Username,
      row.emp4Name,
      bum ? bum.id : null,
      row.line,
    );
    const am = ensureNode(
      'AM',
      row.emp3Username,
      row.emp3Name,
      lm ? lm.id : null,
      row.line,
    );
    const dm = ensureNode(
      'DM',
      row.emp2Username,
      row.emp2Name,
      am ? am.id : null,
      row.line,
    );
    const rep = ensureNode(
      'Rep',
      row.emp1Username,
      row.emp1Name,
      dm ? dm.id : null,
      row.line,
    );

    if (rep) {
      if (!rep.emp1Code && row.emp1Code) rep.emp1Code = row.emp1Code;
      if (!rep.positionId && row.positionId) rep.positionId = row.positionId;
      if (!rep.hiringDate && row.hiringDate) rep.hiringDate = row.hiringDate;
      rep.bricks.push({
        line: row.line,
        brickId: row.brickId,
        brick: row.brick,
        share: row.share,
      });

      const lbKey = `${normalizeKey(row.line)}||${normalizeKey(row.brickId)}`;
      let entry = lineBrickMap.get(lbKey);
      if (!entry) {
        entry = {
          line: row.line,
          brickId: row.brickId,
          brick: row.brick,
          positions: [],
        };
        lineBrickMap.set(lbKey, entry);
      }
      entry.positions.push({
        positionUsername: rep.id,
        displayName: rep.displayName,
        share: row.share,
      });
    }
  }

  // Convert mutable nodes to plain records
  const positionsById: Record<string, OrgPositionNode> = {};
  const rootIds: string[] = [];
  const repNodes: OrgPositionNode[] = [];

  for (const m of nodeMap.values()) {
    const node: OrgPositionNode = {
      id: m.id,
      username: m.username,
      level: m.level,
      displayName: m.displayName,
      isFileVacant: m.isFileVacant,
      parentId: m.parentId,
      childIds: Array.from(m.childIdSet),
      lines: Array.from(m.lineSet).sort(),
      emp1Code: m.emp1Code,
      positionId: m.positionId,
      hiringDate: m.hiringDate,
      bricks: m.bricks,
    };
    positionsById[node.id] = node;
    if (node.level === 'BUM') {
      rootIds.push(node.id);
    } else if (node.level === 'Rep') {
      repNodes.push(node);
    }
  }

  // Build Rep join lookup indexes
  const emp1CodeToRepId = new Map<string, string | null>(); // null = ambiguous
  const repUsernameSet = new Set<string>();
  const nonVacantUniqueNameToRepId = new Map<string, string | null>(); // null = ambiguous

  for (const rep of repNodes) {
    repUsernameSet.add(rep.id);

    if (rep.emp1Code) {
      const codeKey = normalizeKey(rep.emp1Code);
      if (emp1CodeToRepId.has(codeKey)) {
        if (emp1CodeToRepId.get(codeKey) !== rep.id) {
          emp1CodeToRepId.set(codeKey, null);
        }
      } else {
        emp1CodeToRepId.set(codeKey, rep.id);
      }
    }

    if (!rep.isFileVacant && rep.displayName) {
      const nameKey = normalizeKey(rep.displayName);
      if (nonVacantUniqueNameToRepId.has(nameKey)) {
        if (nonVacantUniqueNameToRepId.get(nameKey) !== rep.id) {
          nonVacantUniqueNameToRepId.set(nameKey, null);
        }
      } else {
        nonVacantUniqueNameToRepId.set(nameKey, rep.id);
      }
    }
  }

  // Join sales rows (each row matched at most once)
  const salesByRepId: Record<string, SalesRow[]> = {};
  const unmatchedSalesRows: SalesRow[] = [];
  const allSalesLines = new Set<string>();
  const matchCounts: MatchCounts = {
    emp1Code: 0,
    emp1Username: 0,
    emp1Name: 0,
    unmatched: 0,
  };

  let totalTargetValue = 0;
  let matchedTargetValue = 0;
  let unmatchedTargetValue = 0;
  let totalSalesValue = 0;
  let matchedSalesValue = 0;
  let unmatchedSalesValue = 0;
  let negativeSalesRowCount = 0;
  let negativeSalesTotal = 0;

  const salesRows = salesResult?.rows ?? [];
  const unmatchedL4Map = new Map<string, UnmatchedL4Summary>();
  let keptSalesRowCount = 0;

  for (const row of salesRows) {
    // Ignore excluded lines (e.g. Non_Promoted)
    if (isExcludedLine(row.lineName)) {
      continue;
    }
    // Ignore employees whose name contains Unknown or Others
    if (
      isIgnoredEmployeeName(row.l1Name) ||
      isIgnoredEmployeeName(row.l2Name) ||
      isIgnoredEmployeeName(row.l3Name) ||
      isIgnoredEmployeeName(row.l4Name)
    ) {
      continue;
    }

    const codeKey = normalizeKey(row.employeeCode);
    const l1Key = normalizeKey(row.l1Name);

    let matchedRepId: string | null = null;
    let matchRule: keyof Omit<MatchCounts, 'unmatched'> | null = null;
    if (codeKey && emp1CodeToRepId.get(codeKey)) {
      matchedRepId = emp1CodeToRepId.get(codeKey) ?? null;
      if (matchedRepId) matchRule = 'emp1Code';
    } else if (codeKey && repUsernameSet.has(codeKey)) {
      matchedRepId = codeKey;
      matchRule = 'emp1Username';
    } else if (l1Key && nonVacantUniqueNameToRepId.get(l1Key)) {
      matchedRepId = nonVacantUniqueNameToRepId.get(l1Key) ?? null;
      if (matchedRepId) matchRule = 'emp1Name';
    }

    // Ignore unmatched rows with zero Target and zero Sales (e.g. LY-only former reps)
    if (!matchedRepId && row.targetValue === 0 && row.salesValue === 0) {
      continue;
    }

    keptSalesRowCount++;
    if (row.lineName) {
      allSalesLines.add(row.lineName);
    }

    totalTargetValue += row.targetValue;
    totalSalesValue += row.salesValue;
    if (row.salesValue < 0) {
      negativeSalesRowCount++;
      negativeSalesTotal += row.salesValue;
    }

    if (matchedRepId && matchRule) {
      matchCounts[matchRule]++;
      let bucket = salesByRepId[matchedRepId];
      if (!bucket) {
        bucket = [];
        salesByRepId[matchedRepId] = bucket;
      }
      bucket.push(row);
      matchedTargetValue += row.targetValue;
      matchedSalesValue += row.salesValue;
    } else {
      matchCounts.unmatched++;
      unmatchedSalesRows.push(row);
      unmatchedTargetValue += row.targetValue;
      unmatchedSalesValue += row.salesValue;

      const groupName =
        row.l4Name.trim() || row.l3Name.trim() || row.l1Name.trim() || '(blank)';
      let summary = unmatchedL4Map.get(groupName);
      if (!summary) {
        summary = {
          groupName,
          rowCount: 0,
          targetValue: 0,
          salesValue: 0,
          lastYearValue: 0,
        };
        unmatchedL4Map.set(groupName, summary);
      }
      summary.rowCount++;
      summary.targetValue += row.targetValue;
      summary.salesValue += row.salesValue;
      summary.lastYearValue += row.lastYearValue;
    }
  }

  // Reps with no matched sales rows
  const repsWithNoSales: RepNoSalesEntry[] = repNodes
    .filter((rep) => !salesByRepId[rep.id] || (salesByRepId[rep.id]?.length ?? 0) === 0)
    .map((rep) => ({
      positionUsername: rep.id,
      displayName: rep.displayName,
      emp1Code: rep.emp1Code ?? '',
      lines: rep.lines,
      isFileVacant: rep.isFileVacant,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  // Shared Line-Brick groups (>1 position)
  const sharedLineBricks: SharedLineBrickIssue[] = [];
  for (const entry of lineBrickMap.values()) {
    if (entry.positions.length > 1) {
      const shareSum = entry.positions.reduce((acc, p) => acc + p.share, 0);
      sharedLineBricks.push({
        line: entry.line,
        brickId: entry.brickId,
        brick: entry.brick,
        positions: entry.positions,
        shareSum,
        sumsTo100: Math.abs(shareSum - 1) < 1e-4,
      });
    }
  }
  sharedLineBricks.sort((a, b) => {
    if (a.sumsTo100 !== b.sumsTo100) return a.sumsTo100 ? 1 : -1;
    return `${a.line} ${a.brick}`.localeCompare(`${b.line} ${b.brick}`);
  });

  const unmatchedByL4 = Array.from(unmatchedL4Map.values()).sort(
    (a, b) => b.salesValue - a.salesValue,
  );

  const availableLines = Array.from(allAllocationLines).sort();
  const allocationOnlyLines = availableLines.filter((l) => !allSalesLines.has(l));
  const salesOnlyLines = Array.from(allSalesLines)
    .filter((l) => !allAllocationLines.has(l))
    .sort();

  const allocationMonth = ffResult.allocationMonth;
  const salesMonth = salesResult?.salesMonth ?? null;

  const dataQuality: DataQualityReport = {
    allocationMonth,
    salesMonth,
    monthMismatch: Boolean(
      allocationMonth && salesMonth && allocationMonth !== salesMonth,
    ),
    rawAllocationRowCount: ffResult.rawRowCount,
    droppedEmptyEmp5Count: ffResult.droppedEmptyEmp5Count,
    droppedExcludedBumCounts: ffResult.droppedExcludedBumCounts,
    keptAllocationRowCount,
    totalSalesRowCount: keptSalesRowCount,
    matchCounts,
    totalTargetValue,
    matchedTargetValue,
    unmatchedTargetValue,
    matchedTargetPct:
      totalTargetValue > 0 ? (matchedTargetValue / totalTargetValue) * 100 : null,
    totalSalesValue,
    matchedSalesValue,
    unmatchedSalesValue,
    matchedSalesPct:
      totalSalesValue > 0 ? (matchedSalesValue / totalSalesValue) * 100 : null,
    negativeSalesRowCount,
    negativeSalesTotal,
    unmatchedSalesRows,
    unmatchedByL4,
    repsWithNoSales,
    sharedLineBricks,
    zeroShareRowsCount,
    allocationOnlyLines,
    salesOnlyLines,
  };

  return {
    id: `${allocationMonth ?? 'unknown'}_${salesMonth ?? 'nosales'}`,
    allocationFileName: options?.allocationFileName ?? 'FFAllocation.xlsx',
    salesFileName: options?.salesFileName ?? null,
    loadedAt: options?.loadedAt ?? new Date().toISOString(),
    positionsById,
    rootIds: rootIds.sort((a, b) =>
      (positionsById[a]?.displayName ?? '').localeCompare(
        positionsById[b]?.displayName ?? '',
      ),
    ),
    availableLines,
    salesByRepId,
    dataQuality,
  };
}
