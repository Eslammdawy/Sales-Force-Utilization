/**
 * Two access keys (owner, viewer). Only SHA-256 hashes are stored, in Script
 * Properties. A missing hash denies access.
 */

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8,
  );
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function constantTimeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var len = Math.max(a.length, b.length);
  var diff = a.length ^ b.length;
  for (var i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** @return {'owner'|'viewer'|null} */
function resolveRole(key) {
  if (typeof key !== 'string' || key.length < 32 || key.length > 256) return null;
  var props = PropertiesService.getScriptProperties();
  var ownerHash = props.getProperty('OWNER_KEY_HASH');
  var viewerHash = props.getProperty('VIEWER_KEY_HASH');
  var hash = sha256Hex_(key);
  var isOwner = Boolean(ownerHash) && constantTimeEquals_(hash, ownerHash);
  var isViewer = Boolean(viewerHash) && constantTimeEquals_(hash, viewerHash);
  if (isOwner) return 'owner';
  if (isViewer) return 'viewer';
  return null;
}

/** ~488 random bits from four UUIDv4 values. Never Math.random(). */
function generateAccessKey_(prefix) {
  var raw = '';
  for (var i = 0; i < 4; i++) raw += Utilities.getUuid().replace(/-/g, '');
  return prefix + raw;
}

/** Creates a new key, stores its hash, returns the plain key (shown once). */
function rotateKey_(role) {
  var prefix = role === 'owner' ? 'sfuo_' : 'sfuv_';
  var prop = role === 'owner' ? 'OWNER_KEY_HASH' : 'VIEWER_KEY_HASH';
  var key = generateAccessKey_(prefix);
  PropertiesService.getScriptProperties().setProperty(prop, sha256Hex_(key));
  return key;
}

function revokeViewer_() {
  PropertiesService.getScriptProperties().deleteProperty('VIEWER_KEY_HASH');
}
