// @shared-source: Tooling/public/shared-jsb/mnutils-capability-guard.js
// @shared-tier: public
// @shared-version: 1
// @shared-sha256: f53c64ef40f686d4a8ea45c580bc93337705795feff5f44554aa6ff989715614
// DO NOT EDIT LOCALLY
(function (root) {
  function safeCall(fn, fallback, onError) {
    try { return fn(); } catch (error) {
      if (onError) safeCall(() => onError(error));
      return fallback;
    }
  }
  function probeMNUtils(host) {
    const result = {};
    for (const key of ['MNUtils', 'MNUtil', 'MNNote', 'MNLog', 'MNConnection']) {
      const obj = safeCall(() => host[key]);
      const available = !!obj && ['function', 'object'].includes(typeof obj);
      const methods = [];
      if (available) safeCall(() => {
        for (let p = obj; p && p !== Object.prototype && p !== Function.prototype; p = Object.getPrototypeOf(p)) {
          for (const name of Object.getOwnPropertyNames(p)) {
            if (name !== 'constructor' && !methods.includes(name) &&
                safeCall(() => typeof obj[name] === 'function', false)) methods.push(name);
          }
        }
      });
      result[key] = {available, methods};
    }
    return result;
  }
  function requireCapabilities(host, required) {
    const caps = probeMNUtils(host);
    const missing = required.filter(path => {
      const parts = path.split('.');
      const cap = caps[parts[0]];
      return !cap || !cap.available || parts.length > 2 ||
        (parts.length === 2 && !cap.methods.includes(parts[1]));
    });
    return {ok: !missing.length, missing, degraded: !!missing.length};
  }
  const api = {probeMNUtils, safeCall, requireCapabilities};
  if (typeof module !== 'undefined' && module && module.exports) module.exports = api;
  if (root && !root.MNSharedMNUtilsGuard) root.MNSharedMNUtilsGuard = api;
})(typeof globalThis === 'undefined' ? this : globalThis);
