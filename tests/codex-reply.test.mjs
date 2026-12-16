// The AppHandle adapter runs only in the signed app. Check the contract at
// that seam as well as exercising the native transport in Rust fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const sending = new URL('../src/crates/host/src/handoff/sending/', import.meta.url);
const lines = readFileSync(new URL('desk_lines.rs', sending), 'utf8');
const separate = new URL('desk_codex.rs', sending);
const codex = existsSync(separate) ? readFileSync(separate, 'utf8') : lines;

test('ordinary reply and queue use the same Codex sender with the unmodified step id', () => {
  for (const method of ['reply', 'queue']) {
    const body = lines.split('fn ' + method + '(')[1].split('\n    fn ')[0];
    assert.match(body, /if doer == CODEX \{\s*return codex_send\(self\.0, session, id, text(?:, None)?\);/);
  }
  const request = codex.split('fn codex_send(')[1].split('SendRequest {')[1].split('}')[0];
  for (const field of [
    'provider: Provider::Codex',
    'session_id: thread.to_owned()',
    'request_id: id.to_owned()',
    'text: text.to_owned()',
    'form: PromptForm::Labelled',
    'operation: Operation::Enqueue',
    'expected_turn_id: None',
  ]) assert.ok(request.includes(field + ','), field);
});

test('Codex status checks read the original receipt and require evidence for queued input', () => {
  const lookup = codex.split('fn codex_left(')[1];
  assert.match(lookup, /\.receipt\(Provider::Codex, thread, id\)/);
  assert.match(lookup, /DeliveryState::Queued \| DeliveryState::Uncertain => \{\s*if .*codex_began\(app, thread, id, words\)/);
  assert.match(lookup, /DeliveryState::Started \| DeliveryState::Steered => "started"/);
  assert.doesNotMatch(lookup, /\.send\(|\.offer_codex_reply\(/);
});
