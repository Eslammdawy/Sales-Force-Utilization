/**
 * Spreadsheet menu, triggers, key management UI, Publish action, and copy self-test.
 * Generated keys are displayed ONCE in a modal dialog — never written to cells or logs.
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('SFU')
    .addItem('Publish new data', 'menuPublishNewData')
    .addSeparator()
    .addItem('Rotate owner key', 'menuRotateOwnerKey')
    .addItem('Rotate viewer key', 'menuRotateViewerKey')
    .addItem('Revoke viewer access', 'menuRevokeViewerAccess')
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

function showKeyOnceDialog_(title, key) {
  var safeKey = key.replace(/[^a-zA-Z0-9_]/g, '');
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:system-ui,sans-serif;padding:12px;">' +
      '<p style="font-size:13px;margin:0 0 8px;">Copy this key now. It will <strong>not</strong> be shown again and is not stored in any sheet cell or log.</p>' +
      '<textarea id="k" readonly style="width:100%;height:74px;font-family:monospace;font-size:12px;padding:8px;">' +
      safeKey +
      '</textarea>' +
      '<div style="margin-top:10px;text-align:right;">' +
      '<button onclick="var t=document.getElementById(\'k\');t.select();document.execCommand(\'copy\');this.innerText=\'Copied!\';" style="padding:6px 14px;cursor:pointer;">Copy</button> ' +
      '<button onclick="google.script.host.close()" style="padding:6px 14px;cursor:pointer;">Close</button>' +
      '</div></div>',
  )
    .setWidth(460)
    .setHeight(200);
  SpreadsheetApp.getUi().showModalDialog(html, title);
}

function menuRotateOwnerKey() {
  var ui = SpreadsheetApp.getUi();
  var resp = ui.alert(
    'Rotate owner key',
    'This will immediately invalidate the current owner key. Continue?',
    ui.ButtonSet.YES_NO,
  );
  if (resp !== ui.Button.YES) return;
  var key = rotateKey_('owner');
  showKeyOnceDialog_('New Owner Key (shown once)', key);
}

function menuRotateViewerKey() {
  var ui = SpreadsheetApp.getUi();
  var resp = ui.alert(
    'Rotate viewer key',
    'This will immediately invalidate your manager\'s current viewer key. Continue?',
    ui.ButtonSet.YES_NO,
  );
  if (resp !== ui.Button.YES) return;
  var key = rotateKey_('viewer');
  showKeyOnceDialog_('New Viewer Key (shown once)', key);
}

function menuRevokeViewerAccess() {
  var ui = SpreadsheetApp.getUi();
  var resp = ui.alert(
    'Revoke viewer access',
    'This will delete the viewer key hash so your manager loses access immediately. Continue?',
    ui.ButtonSet.YES_NO,
  );
  if (resp !== ui.Button.YES) return;
  revokeViewer_();
  ui.alert('SFU', 'Viewer access has been revoked.', ui.ButtonSet.OK);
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
