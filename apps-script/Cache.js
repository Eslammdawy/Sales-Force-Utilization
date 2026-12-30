/**
 * Two-level snapshot cache (NO time-based trigger):
 *   L1: CacheService chunks (< 100 KB each, 6-hour TTL)
 *   L2: Single private Drive file overwritten in place (ID in Script Properties)
 * Includes a version-race guard so a build started before an edit is never
 * cached under a stale version.
 */

function getDataVersion_() {
  var props = PropertiesService.getScriptProperties();
  var v = props.getProperty('DATA_VERSION');
  if (!v) {
    v = '1';
    props.setProperty('DATA_VERSION', v);
  }
  return v;
}

function bumpDataVersion_() {
  var props = PropertiesService.getScriptProperties();
  var cur = Number(props.getProperty('DATA_VERSION') || '0');
  var now = Date.now();
  var next = String(Math.max(cur + 1, now));
  props.setProperty('DATA_VERSION', next);
  return next;
}

function saveSnapshotMonths_(allocationMonth, salesMonth) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty('ALLOCATION_MONTH', allocationMonth || '');
  props.setProperty('SALES_MONTH', salesMonth || '');
}

/** Reads ONLY Script Properties — never touches the spreadsheet tabs. */
function getVersionMeta_() {
  var props = PropertiesService.getScriptProperties();
  var version = props.getProperty('DATA_VERSION');
  if (!version) {
    version = '1';
    props.setProperty('DATA_VERSION', version);
  }
  var alloc = props.getProperty('ALLOCATION_MONTH') || null;
  var sales = props.getProperty('SALES_MONTH') || null;
  return {
    version: version,
    allocationMonth: alloc || null,
    salesMonth: sales || null,
  };
}

function cacheKeyPrefix_(version) {
  return 'sfu_snap_v' + SFU.CACHE_SCHEMA_VERSION + '_' + version + '_';
}

function readFromL1Cache_(version) {
  try {
    var cache = CacheService.getScriptCache();
    var prefix = cacheKeyPrefix_(version);
    var metaStr = cache.get(prefix + 'meta');
    if (!metaStr) return null;

    var meta = JSON.parse(metaStr);
    if (!meta || !meta.chunks || meta.chunks <= 0) return null;

    var keys = new Array(meta.chunks);
    for (var i = 0; i < meta.chunks; i++) {
      keys[i] = prefix + i;
    }
    var map = cache.getAll(keys);
    var parts = new Array(meta.chunks);
    for (var j = 0; j < meta.chunks; j++) {
      var chunk = map[keys[j]];
      if (chunk === undefined || chunk === null) {
        return null; // Any missing chunk -> treat as cache miss
      }
      parts[j] = chunk;
    }

    return {
      payload: parts.join(''),
      jsonBytes: meta.jsonBytes,
      gzipBytes: meta.gzipBytes,
      allocationMonth: meta.allocationMonth || null,
      salesMonth: meta.salesMonth || null,
    };
  } catch (e) {
    return null;
  }
}

function writeToL1Cache_(version, entry) {
  try {
    var cache = CacheService.getScriptCache();
    var prefix = cacheKeyPrefix_(version);
    var payload = entry.payload;
    var chunkSize = SFU.CACHE_CHUNK_CHARS;
    var chunks = Math.ceil(payload.length / chunkSize);
    if (chunks <= 0) return false;

    var map = {};
    for (var i = 0; i < chunks; i++) {
      map[prefix + i] = payload.slice(i * chunkSize, (i + 1) * chunkSize);
    }
    map[prefix + 'meta'] = JSON.stringify({
      chunks: chunks,
      jsonBytes: entry.jsonBytes,
      gzipBytes: entry.gzipBytes,
      allocationMonth: entry.allocationMonth || null,
      salesMonth: entry.salesMonth || null,
    });
    cache.putAll(map, SFU.CACHE_TTL_SECONDS);
    return true;
  } catch (e) {
    console.warn('L1 cache write skipped: ' + (e && e.message ? e.message : e));
    return false;
  }
}

function readFromDriveCache_(expectedVersion) {
  try {
    var props = PropertiesService.getScriptProperties();
    var fileId = props.getProperty('SNAPSHOT_FILE_ID');
    if (!fileId) return null;

    var file = DriveApp.getFileById(fileId);
    var content = file.getBlob().getDataAsString('UTF-8');
    if (!content) return null;

    var nl = content.indexOf('\n');
    if (nl < 0) return null;

    var header = JSON.parse(content.slice(0, nl));
    if (
      !header ||
      String(header.version) !== String(expectedVersion) ||
      header.cacheSchema !== SFU.CACHE_SCHEMA_VERSION
    ) {
      return null;
    }

    var payload = content.slice(nl + 1);
    if (!payload) return null;

    return {
      payload: payload,
      jsonBytes: header.jsonBytes,
      gzipBytes: header.gzipBytes,
      allocationMonth: header.allocationMonth || null,
      salesMonth: header.salesMonth || null,
    };
  } catch (e) {
    return null;
  }
}

function writeToDriveCache_(version, entry) {
  var header = JSON.stringify({
    version: version,
    cacheSchema: SFU.CACHE_SCHEMA_VERSION,
    jsonBytes: entry.jsonBytes,
    gzipBytes: entry.gzipBytes,
    allocationMonth: entry.allocationMonth || null,
    salesMonth: entry.salesMonth || null,
    writtenAt: new Date().toISOString(),
  });
  var content = header + '\n' + entry.payload;

  var props = PropertiesService.getScriptProperties();
  var fileId = props.getProperty('SNAPSHOT_FILE_ID');
  if (fileId) {
    try {
      var existing = DriveApp.getFileById(fileId);
      existing.setContent(content);
      return fileId;
    } catch (e) {
      // File may have been deleted — recreate below
    }
  }
  var created = DriveApp.createFile(SFU.SNAPSHOT_FILE_NAME, content, MimeType.PLAIN_TEXT);
  var newId = created.getId();
  props.setProperty('SNAPSHOT_FILE_ID', newId);
  return newId;
}

function getOrBuildSnapshot_(ss) {
  var version = getDataVersion_();

  var l1 = readFromL1Cache_(version);
  if (l1) {
    return {
      version: version,
      source: 'cache',
      payload: l1.payload,
      jsonBytes: l1.jsonBytes,
      gzipBytes: l1.gzipBytes,
    };
  }

  var l2 = readFromDriveCache_(version);
  if (l2) {
    writeToL1Cache_(version, l2);
    return {
      version: version,
      source: 'drive',
      payload: l2.payload,
      jsonBytes: l2.jsonBytes,
      gzipBytes: l2.gzipBytes,
    };
  }

  var t0 = Date.now();
  var built = buildSnapshotData_(ss, version);
  var buildMs = Date.now() - t0;

  // Version-race guard: if data changed during build, return without caching
  var latestVersion = getDataVersion_();
  if (latestVersion === version) {
    try {
      writeToDriveCache_(version, built);
    } catch (e) {
      console.warn('Drive cache write failed: ' + (e && e.message ? e.message : e));
    }
    writeToL1Cache_(version, built);
    saveSnapshotMonths_(built.allocationMonth, built.salesMonth);
  }

  return {
    version: version,
    source: 'build',
    payload: built.payload,
    jsonBytes: built.jsonBytes,
    gzipBytes: built.gzipBytes,
    buildMs: buildMs,
  };
}

function rebuildCachesForCurrentVersion_(ss) {
  var version = getDataVersion_();
  var t0 = Date.now();
  var built = buildSnapshotData_(ss, version);
  var buildMs = Date.now() - t0;

  var latestVersion = getDataVersion_();
  if (latestVersion !== version) {
    return {
      ok: false,
      version: version,
      jsonBytes: built.jsonBytes,
      gzipBytes: built.gzipBytes,
      buildMs: buildMs,
      allocationMonth: built.allocationMonth,
      salesMonth: built.salesMonth,
    };
  }

  writeToDriveCache_(version, built);
  writeToL1Cache_(version, built);
  saveSnapshotMonths_(built.allocationMonth, built.salesMonth);

  return {
    ok: true,
    version: version,
    jsonBytes: built.jsonBytes,
    gzipBytes: built.gzipBytes,
    buildMs: buildMs,
    allocationMonth: built.allocationMonth,
    salesMonth: built.salesMonth,
  };
}
