/**
 * Package entry for Codex mode.
 *
 * The implementation lives in `host.js`; this module is the stable entry the
 * package manifest exports, so an existing Loader resolution keeps working
 * after the implementation file is revised.
 */
export { apply, inject } from './host.js'
