export const BRANCH_TIMEZONE = 'Asia/Damascus';
export const POLL_MS = 15000;      // polling fallback interval while the live stream is down
export const STALE_AFTER_MS = 45000; // no successful sync for this long => "not synchronized"
export const BUILD = '0.2.0'; // must equal package.json version (checked by tests); used to detect a stale server
