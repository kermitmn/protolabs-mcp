// Safety rules, kept as pure functions so they are unit-tested (test/guards.test.mjs).
import { statSync } from 'node:fs';
import { extname, isAbsolute } from 'node:path';

// Hosts the tools may open or act on. Override with PROTOLABS_ALLOWED_HOSTS (comma-separated).
export const ALLOWED_HOSTS = (process.env.PROTOLABS_ALLOWED_HOSTS ?? 'protolabs.com')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

export function isAllowedUrl(url, allowed = ALLOWED_HOSTS) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  return allowed.some((a) => host === a || host.endsWith(`.${a}`));
}

// Sign-in pages: the person signs in by hand, so no tool reads or acts on them.
// Override with PROTOLABS_SIGNIN_HOSTS (comma-separated).
export const SIGNIN_HOSTS = (process.env.PROTOLABS_SIGNIN_HOSTS ?? 'identity.protolabs.com')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

export function isSignInUrl(url, signin = SIGNIN_HOSTS) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return signin.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

// URLs shown to Claude drop sign-in codes and tokens (e.g. the OAuth /handshake?code=… redirect)
// and analytics noise.
const SECRET_PARAMS = /^(code|state|session_state|id_token|access_token|refresh_token|token|nonce|code_challenge|_gl|gclid|fbclid)$/i;

export function redactUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  for (const k of [...u.searchParams.keys()]) if (SECRET_PARAMS.test(k)) u.searchParams.set(k, '[redacted]');
  if (/token|code=/i.test(u.hash)) u.hash = '#[redacted]';
  return u.toString().replace(/%5Bredacted%5D/g, '[redacted]');
}

// A person places orders, not Claude. Clicking a control whose label matches this is refused.
// "Checkout" / "review order" stay allowed so Claude can get as far as the review screen.
const ORDER_COMMIT =
  /\b(place|submit|confirm|complete|finali[sz]e)\s+(my\s+|your\s+|the\s+)?order\b|\bbuy\s+now\b|\bpay(\s+now)?\b|\bpurchase\b|\bauthori[sz]e\s+payment\b/i;

export function isOrderCommitLabel(label) {
  return ORDER_COMMIT.test(String(label ?? '').replace(/\s+/g, ' '));
}

// Removing/deleting/archiving is hard to undo, so click needs confirm: true, which Claude
// sets only when the person asked for that specific removal.
// "Request for Quote" sends the quote to Protolabs staff for a manual quote: also confirm-first.
const DESTRUCTIVE_WORD = /\b(remove|delete|archive|discard|cancel)\b|\brequest (a |for )?quote\b/i;
const DESTRUCTIVE_TSEL = /(remove|delete|archive|discard|cancel)[A-Z]|\brequestButton\b/; // camelCase t-sel, e.g. removeQuoteLineItemOption

export function isDestructiveLabel(label) {
  const s = String(label ?? '');
  return DESTRUCTIVE_WORD.test(s) || DESTRUCTIVE_TSEL.test(s);
}

// Claude never types into password, card or one-time-code fields: the person signs in themselves.
export function isSensitiveField({ type = '', name = '', id = '', autocomplete = '', label = '' } = {}) {
  if (String(type).toLowerCase() === 'password') return true;
  const hay = `${name} ${id} ${autocomplete} ${label}`.toLowerCase();
  return /password|passwd|one-time-code|\botp\b|cc-(number|csc|exp)|card.?number|\bcvv\b|\bcvc\b|security code/.test(hay);
}

export const CAD_EXTENSIONS = new Set([
  '.step', '.stp', '.iges', '.igs', '.sldprt', '.stl', '.x_t', '.x_b', '.ipt', '.prt',
  '.catpart', '.3dm', '.sat', '.par', '.dxf', '.dwg', '.zip',
]);
export const MAX_UPLOAD_BYTES = 125 * 1024 * 1024; // the Protolabs upload page's limit

export function checkUploadFile(path) {
  if (!isAbsolute(path)) return `Use an absolute path (got "${path}").`;
  const ext = extname(path).toLowerCase();
  if (!CAD_EXTENSIONS.has(ext)) return `"${ext || 'no extension'}" is not a CAD format this server uploads. Allowed: ${[...CAD_EXTENSIONS].join(', ')}.`;
  let st;
  try {
    st = statSync(path);
  } catch {
    return `File not found: ${path}`;
  }
  if (!st.isFile()) return `Not a file: ${path}`;
  if (st.size > MAX_UPLOAD_BYTES) return `File is ${(st.size / 1048576).toFixed(1)} MB; the limit is 125 MB.`;
  return null;
}
