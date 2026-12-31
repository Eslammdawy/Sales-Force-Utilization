/**
 * Spreadsheet menu, triggers, Publish action, and copy self-test.
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('SFU')
    .addItem('Publish new data', 'menuPublishNewData')
    .addSeparator()
    .addItem('Import historical sales month', 'menuImportHistoryMonth')
    .addItem('Check unmatched history bricks', 'menuCheckUnmatchedHistoryBricks')
    .addSeparator()
    .addItem('Install onChange trigger', 'menuInstallOnChangeTrigger')
    .addItem('Run copy self-test', 'menuSelfTestOnCopy')
    .addToUi();
}

/**
 * Simple trigger: ONLY bumps version (simple triggers cannot write to Drive).
 */
function onEdit(e) {
  try {
    var sheetName = e && e.range && e.range.getSheet ? e.range.getSheet().getName() : '';
    if (sheetName === SFU.FF_SHEET || SFU.SALES_SHEETS.indexOf(sheetName) !== -1) {
      bumpDataVersion_();
    }
  } catch (err) {
    // Never break manual editing
  }
}

/** Installable onChange trigger handler (imports, row insertions, structural changes). */
function onSheetChange() {
  bumpDataVersion_();
}

function menuInstallOnChangeTrigger() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'onSheetChange') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('onSheetChange').forSpreadsheet(ss).onChange().create();
  ui.alert('SFU', 'Installed onChange trigger for automatic version bumps.', ui.ButtonSet.OK);
}

function menuPublishNewData() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  bumpDataVersion_();
  var res = rebuildCachesForCurrentVersion_(ss);
  if (!res.ok) {
    ui.alert(
      'SFU Publish',
      'Data changed again while building snapshot. Please run "Publish new data" once more.',
      ui.ButtonSet.OK,
    );
    return;
  }
  ui.alert(
    'SFU Published',
    [
      'Version: ' + res.version,
      'Allocation month: ' + (res.allocationMonth || 'none'),
      'Sales month: ' + (res.salesMonth || 'none'),
      'JSON size: ' + Math.round(res.jsonBytes / 1024) + ' KB',
      'Gzipped size: ' + Math.round(res.gzipBytes / 1024) + ' KB',
      'Build time: ' + res.buildMs + ' ms',
      '',
      'Both CacheService and the private Drive cache were updated.',
    ].join('\n'),
    ui.ButtonSet.OK,
  );
}

function menuImportHistoryMonth() {
  var ui = SpreadsheetApp.getUi();
  try {
    var res = importHistoryMonth_();
    ui.alert(
      'SFU History Imported',
      [
        'Imported month(s): ' + res.importedMonths.join(', '),
        'Kept months (' + res.keptMonths.length + '/' + SFU.HISTORY_MAX_MONTHS + '): ' + res.keptMonths.join(', '),
        'Staging rows read: ' + res.stagingRowsRead,
        'History rows written: ' + res.historyRowCount,
        'Indexed bricks: ' + res.indexedBrickCount,
        'History version: ' + res.historyVersion,
        'Duration: ' + res.durationMs + ' ms',
        '',
        'Sheet1 was left untouched. Brick history cache has been invalidated.',
      ].join('\n'),
      ui.ButtonSet.OK,
    );
  } catch (err) {
    ui.alert(
      'SFU History Import Failed',
      err && err.message ? err.message : String(err),
      ui.ButtonSet.OK,
    );
  }
}

function menuCheckUnmatchedHistoryBricks() {
  var ui = SpreadsheetApp.getUi();
  try {
    var report = checkUnmatchedHistoryBricks_(SpreadsheetApp.getActiveSpreadsheet());
    var lines = [
      'Master bricks (active FFAllocation): ' + report.totalMasterBricks,
      'Matched in History Index: ' + report.matchedCount,
      'Unmatched bricks: ' + report.unmatchedCount,
    ];
    if (report.unmatchedBricks.length > 0) {
      var shown = report.unmatchedBricks.slice(0, 50);
      lines.push('');
      lines.push('Unmatched list' + (report.unmatchedBricks.length > 50 ? ' (first 50):' : ':'));
      lines.push(shown.join(', '));
    }
    ui.alert('SFU Unmatched History Bricks', lines.join('\n'), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert(
      'SFU Unmatched Bricks Check Failed',
      err && err.message ? err.message : String(err),
      ui.ButtonSet.OK,
    );
  }
}

/**
 * Self-test intended ONLY for a COPY of the sheet. Refuses to run unless
 * Script Property IS_TEST_COPY === 'true'. Never logs real employee names.
 */
function menuSelfTestOnCopy() {
  var ui = SpreadsheetApp.getUi();
  var isCopy = PropertiesService.getScriptProperties().getProperty('IS_TEST_COPY');
  if (isCopy !== 'true') {
    ui.alert(
      'SFU Self-Test Blocked',
      'Refusing to run on the live spreadsheet. Set Script Property IS_TEST_COPY=true ONLY on a copy.',
      ui.ButtonSet.OK,
    );
    return;
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ctx = getFFWriteContext_(ss);
  var excludedSet = buildExcludedBumSet_();
  var repCandidate = null;
  var dmCandidate = null;

  for (var r = 0; r < ctx.numRows; r++) {
    var emp5 = cellToString(ctx.cols[ctx.colMap.Emp5Name][r], 'text', ctx.timeZone);
    if (!emp5 || excludedSet[emp5.toLowerCase()]) continue;
    if (!repCandidate) {
      var rName = cellToString(ctx.cols[ctx.colMap.Emp1Name][r], 'text', ctx.timeZone);
      var rUser = normalizeKey(cellToString(ctx.cols[ctx.colMap.Emp1Username][r], 'text', ctx.timeZone));
      if (rUser && SFU.VACANT_RE.test(rName)) {
        repCandidate = { username: rUser, currentName: rName };
      }
    }
    if (!dmCandidate) {
      var dName = cellToString(ctx.cols[ctx.colMap.Emp2Name][r], 'text', ctx.timeZone);
      var dUser = normalizeKey(cellToString(ctx.cols[ctx.colMap.Emp2Username][r], 'text', ctx.timeZone));
      if (dUser && SFU.VACANT_RE.test(dName)) {
        dmCandidate = { username: dUser, currentName: dName };
      }
    }
    if (repCandidate && dmCandidate) break;
  }

  function snapshotMatrix() {
    var vals = ctx.sheet.getRange(1, 1, ctx.sheet.getLastRow(), ctx.sheet.getLastColumn()).getValues();
    return vals.map(function (row) {
      return row.map(function (cell) { return encodeTyped(cell); });
    });
  }

  function diffCount(a, b) {
    var count = 0;
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < a[i].length; j++) {
        if (a[i][j] !== b[i][j]) count++;
      }
    }
    return count;
  }

  var report = [];
  var today = Utilities.formatDate(new Date(), ctx.timeZone, 'yyyy-MM-dd');

  var tests = [];
  if (repCandidate) tests.push({ label: 'Rep', level: 'Rep', c: repCandidate });
  if (dmCandidate) tests.push({ label: 'DM', level: 'DM', c: dmCandidate });

  for (var t = 0; t < tests.length; t++) {
    var spec = tests[t];
    var before = snapshotMatrix();
    var saved = handleSaveHire_(ss, {
      positionUsername: spec.c.username,
      level: spec.level,
      expectedCurrentName: spec.c.currentName,
      newName: 'SELF_TEST_PERSON_' + spec.label,
      hiringDate: today,
      salary: 12345,
      yearsOfExperience: 2,
    });
    var afterSave = snapshotMatrix();
    var changedOnSave = diffCount(before, afterSave);

    handleRemoveHire_(ss, { hireId: saved.hire.hireId });
    var afterUndo = snapshotMatrix();
    var diffAfterUndo = diffCount(before, afterUndo);

    report.push(
      spec.label +
        ': changedOnSave=' + changedOnSave +
        ', diffAfterUndo=' + diffAfterUndo +
        ' (' + (diffAfterUndo === 0 ? 'EXACT RESTORE PASS' : 'FAIL') + ')',
    );
  }

  ui.alert('SFU Copy Self-Test', report.join('\n') || 'No vacant candidates found.', ui.ButtonSet.OK);
}
