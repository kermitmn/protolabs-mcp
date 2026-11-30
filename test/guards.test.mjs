import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDestructiveLabel, redactUrl, isAllowedUrl, isSignInUrl, isOrderCommitLabel, isSensitiveField, checkUploadFile } from '../src/guards.mjs';

test('only https protolabs.com and its subdomains are allowed', () => {
  assert.ok(isAllowedUrl('https://www.protolabs.com/'));
  assert.ok(isAllowedUrl('https://protolabs.com/quote'));
  assert.ok(isAllowedUrl('https://app.protolabs.com/parts/123'));
  assert.ok(!isAllowedUrl('http://www.protolabs.com/'));
  assert.ok(!isAllowedUrl('https://protolabs.com.evil.example/'));
  assert.ok(!isAllowedUrl('https://notprotolabs.com/'));
  assert.ok(!isAllowedUrl('https://login.microsoftonline.com/'));
  assert.ok(!isAllowedUrl('not a url'));
});

test('the sign-in host is recognised, so tools stay off it', () => {
  assert.ok(isSignInUrl('https://identity.protolabs.com/signin?lang=en-US'));
  assert.ok(!isSignInUrl('https://buildit.protolabs.com/'));
  assert.ok(!isSignInUrl('https://www.protolabs.com/'));
});

test('sign-in codes and tokens are removed from URLs shown to Claude', () => {
  const out = redactUrl('https://buildit.protolabs.com/handshake?code=ABC123&state=xyz&session_state=s1&iss=https%3A%2F%2Fidentity.example&lang=en-US');
  assert.doesNotMatch(out, /ABC123|xyz|s1(&|$)/);
  assert.match(out, /lang=en-US/);
  assert.equal(redactUrl('https://buildit.protolabs.com/orders/42'), 'https://buildit.protolabs.com/orders/42');
});

test('order-committing controls are recognised', () => {
  for (const l of ['Place Order', 'Submit order', 'Confirm your order', 'Complete Order', 'Pay now', 'Pay', 'Buy now', 'Purchase', 'Authorize payment']) {
    assert.ok(isOrderCommitLabel(l), l);
  }
  for (const l of ['Proceed to checkout', 'Review order', 'Order history', 'Reorder this part', 'Payment method', 'Get quote', 'Add to cart', 'Upload part']) {
    assert.ok(!isOrderCommitLabel(l), l);
  }
});

test('password, card and one-time-code fields are refused', () => {
  assert.ok(isSensitiveField({ type: 'password' }));
  assert.ok(isSensitiveField({ autocomplete: 'one-time-code' }));
  assert.ok(isSensitiveField({ autocomplete: 'cc-number' }));
  assert.ok(isSensitiveField({ name: 'cardNumber' }));
  assert.ok(isSensitiveField({ label: 'CVV' }));
  assert.ok(!isSensitiveField({ type: 'text', name: 'quantity', label: 'Quantity' }));
  assert.ok(!isSensitiveField({ type: 'email', name: 'email' }));
});

test('upload files are checked before touching the browser', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plmcp-'));
  const step = join(dir, 'bracket.STEP');
  writeFileSync(step, 'ISO-10303-21;');
  assert.equal(checkUploadFile(step), null);
  assert.match(checkUploadFile('relative/part.step'), /absolute/);
  assert.match(checkUploadFile(join(dir, 'notes.txt')), /not a CAD format/);
  assert.match(checkUploadFile(join(dir, 'missing.stp')), /not found/);
});

test('remove/delete/archive controls are flagged, ordinary ones are not', () => {
  for (const l of ['Remove Part', 'Remove From Production Catalog', 'Archive', 'Delete', 'x removeQuoteLineItemOption', 'archiveProjectOption', 'Request for Quote', 'requestButton']) {
    assert.ok(isDestructiveLabel(l), l);
  }
  for (const l of ['View Analysis', 'Configure Part', 'Duplicate Part', 'Rename Part', 'Checkout Now', 'quoteLineItemMenuOption', 'Review Quote', 'Get a new quote']) {
    assert.ok(!isDestructiveLabel(l), l);
  }
});
