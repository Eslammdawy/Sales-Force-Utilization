import {
  EXCLUDED_BUM_NAMES,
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
const EXCLUDED_BUM_SET = new Set<string>(EXCLUDED_BUM_NAMES);

function looseName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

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
  ffDisplayName?: string;
  source: 'allocation' | 'sales';
  position?: string;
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
    protectedHireUsernames?: Set<string>;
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
        ffDisplayName: rawName.trim(),
        source: 'allocation',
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
      isIgnoredEmployeeName(row.emp5Name) ||
      (row.position && isIgnoredEmployeeName(row.position))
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
      if (!rep.position && row.position) rep.position = row.position;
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
      ffDisplayName: m.ffDisplayName,
      source: m.source,
      position: m.position,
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
  const positionToRepId = new Map<string, string | null>(); // null = ambiguous
  const emp1CodeToRepId = new Map<string, string | null>(); // null = ambiguous
  const repUsernameSet = new Set<string>();
  const nonVacantUniqueNameToRepId = new Map<string, string | null>(); // null = ambiguous

  for (const rep of repNodes) {
    repUsernameSet.add(rep.id);

    if (rep.position) {
      const posKey = normalizeKey(rep.position);
      if (positionToRepId.has(posKey)) {
        if (positionToRepId.get(posKey) !== rep.id) {
          positionToRepId.set(posKey, null);
        }
      } else {
        positionToRepId.set(posKey, rep.id);
      }
    }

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

  // Helper indexes for attaching Sales-only L1PosName positions to the org tree
  const dmUsernameByPosition = ffResult.dmUsernameByPosition ?? {};
  const nodesByLevelAndName = new Map<OrgLevel, Map<string, OrgPositionNode[]>>();
  const indexNodeByLevelAndName = (node: OrgPositionNode) => {
    const k = looseName(node.displayName);
    if (!k) return;
    let levelMap = nodesByLevelAndName.get(node.level);
    if (!levelMap) {
      levelMap = new Map<string, OrgPositionNode[]>();
      nodesByLevelAndName.set(node.level, levelMap);
    }
    const list = levelMap.get(k);
    if (!list) {
      levelMap.set(k, [node]);
    } else if (!list.some((n) => n.id === node.id)) {
      list.push(node);
    }
  };
  for (const node of Object.values(positionsById)) {
    indexNodeByLevelAndName(node);
  }

  const findExistingManager = (
    level: OrgLevel,
    rawName: string,
    parentNode: OrgPositionNode | null,
  ): OrgPositionNode | null => {
    const key = looseName(rawName);
    if (!key) return null;
    if (parentNode) {
      for (const childId of parentNode.childIds) {
        const child = positionsById[childId];
        if (child && child.level === level && looseName(child.displayName) === key) {
          return child;
        }
      }
    }
    const candidates = nodesByLevelAndName.get(level)?.get(key) ?? [];
    if (candidates.length === 1) return candidates[0] ?? null;
    if (candidates.length > 1 && parentNode) {
      const sameParent = candidates.find((c) => c.parentId === parentNode.id);
      if (sameParent) return sameParent;
    }
    return null;
  };

  const linkChild = (parent: OrgPositionNode | null, child: OrgPositionNode) => {
    if (!parent) return;
    if (!child.parentId) child.parentId = parent.id;
    if (!parent.childIds.includes(child.id)) {
      parent.childIds.push(child.id);
    }
  };

  const mergeLines = (node: OrgPositionNode, linesToAdd: string[]) => {
    let changed = false;
    for (const l of linesToAdd) {
      if (l && !node.lines.includes(l)) {
        node.lines.push(l);
        changed = true;
      }
    }
    if (changed) node.lines.sort();
  };

  const ensureSalesManagerNode = (
    level: OrgLevel,
    id: string,
    username: string,
    displayName: string,
    parent: OrgPositionNode | null,
    position?: string,
  ): OrgPositionNode => {
    const existing = positionsById[id];
    if (existing) {
      linkChild(parent, existing);
      return existing;
    }
    const created: OrgPositionNode = {
      id,
      username: username.trim() || id,
      level,
      displayName: displayName.trim() || username.trim() || id,
      source: 'sales',
      position: position?.trim() || undefined,
      isFileVacant: isVacantName(displayName),
      parentId: parent ? parent.id : null,
      childIds: [],
      lines: [],
      bricks: [],
    };
    positionsById[created.id] = created;
    if (level === 'BUM' && !rootIds.includes(created.id)) {
      rootIds.push(created.id);
    }
    linkChild(parent, created);
    indexNodeByLevelAndName(created);
    return created;
  };

  const salesAddedPosToRepId = new Map<string, string>();
  const salesNameByRepId = new Map<string, string>();

  // Filter Sales rows up front
  const filteredSalesRows: SalesRow[] = [];
  for (const row of salesResult?.rows ?? []) {
    if (isExcludedLine(row.lineName)) continue;
    if (
      isIgnoredEmployeeName(row.l1Name) ||
      isIgnoredEmployeeName(row.l2Name) ||
      isIgnoredEmployeeName(row.l3Name) ||
      isIgnoredEmployeeName(row.l4Name) ||
      (row.l5Name && isIgnoredEmployeeName(row.l5Name)) ||
      (row.l1PosName && isIgnoredEmployeeName(row.l1PosName)) ||
      (row.l2PosName && isIgnoredEmployeeName(row.l2PosName))
    ) {
      continue;
    }
    if (row.l5Name && EXCLUDED_BUM_SET.has(normalizeKey(row.l5Name))) {
      continue;
    }
    filteredSalesRows.push(row);
  }

  const hasPositionColumn = filteredSalesRows.some((r) => Boolean(r.l1PosName?.trim()));
  const activeSalesOnlyPositions = new Set<string>();
  for (const row of filteredSalesRows) {
    const rawPos = row.l1PosName?.trim() ?? '';
    if (!rawPos) continue;
    const posKey = normalizeKey(rawPos);
    if (!positionToRepId.has(posKey) && (row.targetValue !== 0 || row.salesValue !== 0)) {
      activeSalesOnlyPositions.add(posKey);
    }
  }

  const resolveOrCreateSalesOnlyRep = (row: SalesRow): OrgPositionNode | null => {
    const rawPos = row.l1PosName?.trim() ?? '';
    const posKey = normalizeKey(rawPos);
    if (!posKey) return null;

    const existingRepId = salesAddedPosToRepId.get(posKey);
    if (existingRepId && positionsById[existingRepId]) {
      return positionsById[existingRepId]!;
    }

    const l5Name = row.l5Name?.trim() ?? '';
    const l4Name = row.l4Name?.trim() ?? '';
    const l3Name = row.l3Name?.trim() ?? '';
    const l2Name = row.l2Name?.trim() ?? '';
    const l2PosName = row.l2PosName?.trim() ?? '';
    const l1Name = row.l1Name.trim();

    if (!l5Name && !l4Name && !l3Name && !l2Name && !l2PosName) {
      return null;
    }

    let bum: OrgPositionNode | null = null;
    if (l5Name) {
      bum =
        findExistingManager('BUM', l5Name, null) ??
        ensureSalesManagerNode('BUM', `sales_bum_${normalizeKey(l5Name)}`, l5Name, l5Name, null);
    }

    let lm: OrgPositionNode | null = null;
    if (l4Name) {
      lm =
        findExistingManager('LM', l4Name, bum) ??
        ensureSalesManagerNode('LM', `sales_lm_${normalizeKey(l4Name)}`, l4Name, l4Name, bum);
    }

    let am: OrgPositionNode | null = null;
    if (l3Name) {
      am =
        findExistingManager('AM', l3Name, lm) ??
        ensureSalesManagerNode('AM', `sales_am_${normalizeKey(l3Name)}`, l3Name, l3Name, lm);
    }

    let dm: OrgPositionNode | null = null;
    const dmKeyFromPos = l2PosName ? dmUsernameByPosition[normalizeKey(l2PosName)] : undefined;
    if (dmKeyFromPos && positionsById[dmKeyFromPos]) {
      dm = positionsById[dmKeyFromPos]!;
    } else if (l2Name) {
      dm = findExistingManager('DM', l2Name, am);
    }
    if (!dm && (l2PosName || l2Name)) {
      const dmId = dmKeyFromPos || `sales_dm_${normalizeKey(l2PosName || l2Name)}`;
      dm = ensureSalesManagerNode(
        'DM',
        dmId,
        dmKeyFromPos || l2PosName || l2Name,
        l2Name || l2PosName,
        am ?? lm ?? bum,
        l2PosName,
      );
    }

    const parent = dm ?? am ?? lm ?? bum;
    if (!parent) return null;

    // Inherit lines from the nearest parent when Sales doesn't provide LineName
    const effectiveLines = row.lineName.trim()
      ? [row.lineName.trim()]
      : dm && dm.lines.length > 0
        ? [...dm.lines]
        : am && am.lines.length > 0
          ? [...am.lines]
          : lm && lm.lines.length > 0
            ? [...lm.lines]
            : bum && bum.lines.length > 0
              ? [...bum.lines]
              : ['Unassigned'];

    for (const mgr of [bum, lm, am, dm]) {
      if (mgr && mgr.source === 'sales') {
        mergeLines(mgr, effectiveLines);
      }
    }

    const repNode: OrgPositionNode = {
      id: posKey,
      username: rawPos,
      level: 'Rep',
      displayName: l1Name || rawPos,
      source: 'sales',
      position: rawPos,
      isFileVacant: isVacantName(l1Name || rawPos),
      parentId: parent.id,
      childIds: [],
      lines: [...effectiveLines].sort(),
      bricks: [],
    };
    positionsById[repNode.id] = repNode;
    repNodes.push(repNode);
    linkChild(parent, repNode);
    indexNodeByLevelAndName(repNode);
    salesAddedPosToRepId.set(posKey, repNode.id);
    return repNode;
  };

  // Join sales rows (each row matched at most once)
  const salesByRepId: Record<string, SalesRow[]> = {};
  const unmatchedSalesRows: SalesRow[] = [];
  const allSalesLines = new Set<string>();
  const matchCounts: MatchCounts = {
    position: 0,
    salesAdded: 0,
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

  const unmatchedL4Map = new Map<string, UnmatchedL4Summary>();
  let keptSalesRowCount = 0;

  for (const row of filteredSalesRows) {
    const rawPos = row.l1PosName?.trim() ?? '';
    const posKey = normalizeKey(rawPos);
    const codeKey = normalizeKey(row.employeeCode);
    const l1Key = normalizeKey(row.l1Name);

    let matchedRepId: string | null = null;
    let matchRule: keyof Omit<MatchCounts, 'unmatched'> | null = null;

    if (posKey) {
      const byPos = positionToRepId.get(posKey);
      if (byPos) {
        matchedRepId = byPos;
        matchRule = 'position';
        const sName = row.l1Name.trim();
        if (sName && !salesNameByRepId.has(matchedRepId)) {
          salesNameByRepId.set(matchedRepId, sName);
        }
      } else if (activeSalesOnlyPositions.has(posKey)) {
        const createdRep = resolveOrCreateSalesOnlyRep(row);
        if (createdRep) {
          matchedRepId = createdRep.id;
          matchRule = 'salesAdded';
        }
      } else {
        // Zero-value row for an inactive Sales-only position
        continue;
      }
    } else if (!hasPositionColumn) {
      // Legacy Excel fallback (files without L1PosName)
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

  // Apply Sales.L1Name override on matched FFAllocation Reps unless protected by an active current-month hire
  const protectedHires = options?.protectedHireUsernames;
  for (const [repId, salesName] of salesNameByRepId.entries()) {
    const rep = positionsById[repId];
    if (!rep || !salesName) continue;
    rep.salesDisplayName = salesName;
    if (!protectedHires?.has(repId)) {
      rep.displayName = salesName;
      rep.isFileVacant = isVacantName(salesName);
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
  const hasSalesLines = allSalesLines.size > 0;
  const allocationOnlyLines = hasSalesLines
    ? availableLines.filter((l) => !allSalesLines.has(l))
    : [];
  const salesOnlyLines = hasSalesLines
    ? Array.from(allSalesLines)
        .filter((l) => !allAllocationLines.has(l))
        .sort()
    : [];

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
