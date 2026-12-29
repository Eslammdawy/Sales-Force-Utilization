/**
 * Web app entry point (doPost).
 * Requests are POSTed as text/plain JSON to avoid CORS preflight.
 */

var OWNER_ONLY_ACTIONS = {
  saveHire: true,
  removeHire: true,
  closeHire: true,
};

function jsonResponse_(body) {
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents;
    if (!raw) {
      return jsonResponse_({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Empty request body.' },
      });
    }

    var body;
    try {
      body = JSON.parse(raw);
    } catch (parseErr) {
      return jsonResponse_({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON.' },
      });
    }

    var role = resolveRole(body && body.key);
    if (!role) {
      return jsonResponse_({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Invalid or missing access key.' },
      });
    }

    var action = body && body.action;
    if (typeof action !== 'string' || !action) {
      return jsonResponse_({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Action is required.', field: 'action' },
      });
    }

    if (OWNER_ONLY_ACTIONS[action] && role !== 'owner') {
      return jsonResponse_({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Read-only access key cannot modify data.' },
      });
    }

    var data;
    if (action === 'version') {
      // Must NOT read data tabs
      var meta = getVersionMeta_();
      data = {
        version: meta.version,
        allocationMonth: meta.allocationMonth,
        salesMonth: meta.salesMonth,
        role: role,
        serverTime: new Date().toISOString(),
      };
    } else if (action === 'snapshot') {
      var curVersion = getDataVersion_();
      if (body.knownVersion && String(body.knownVersion) === String(curVersion)) {
        data = { notModified: true, version: curVersion };
      } else {
        var ss = SpreadsheetApp.getActiveSpreadsheet();
        var snap = getOrBuildSnapshot_(ss);
        data = {
          version: snap.version,
          source: snap.source,
          encoding: 'gzip+base64',
          payload: snap.payload,
          jsonBytes: snap.jsonBytes,
          gzipBytes: snap.gzipBytes,
        };
        if (snap.buildMs !== undefined) data.buildMs = snap.buildMs;
      }
    } else if (action === 'hires') {
      var ssH = SpreadsheetApp.getActiveSpreadsheet();
      data = { hires: readAllHires_(ssH, role === 'owner') };
    } else if (action === 'saveHire') {
      data = handleSaveHire_(SpreadsheetApp.getActiveSpreadsheet(), body);
    } else if (action === 'removeHire') {
      data = handleRemoveHire_(SpreadsheetApp.getActiveSpreadsheet(), body);
    } else if (action === 'closeHire') {
      data = handleCloseHire_(SpreadsheetApp.getActiveSpreadsheet(), body);
    } else {
      throw apiError('VALIDATION_ERROR', 'Unknown action: ' + action, 'action');
    }

    return jsonResponse_({ ok: true, data: data });
  } catch (err) {
    if (err && err.isApiError) {
      var errObj = { code: err.code, message: err.message };
      if (err.field) errObj.field = err.field;
      if (err.current !== undefined) errObj.current = err.current;
      return jsonResponse_({ ok: false, error: errObj });
    }
    console.error('Unhandled error in doPost: ' + (err && err.stack ? err.stack : err));
    return jsonResponse_({
      ok: false,
      error: { code: 'SERVER_ERROR', message: err && err.message ? err.message : 'Internal server error.' },
    });
  }
}
