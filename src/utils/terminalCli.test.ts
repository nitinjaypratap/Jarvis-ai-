import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJarvisCli } from './terminalCli';

test('parseJarvisCli parses --exec, --status, --app --send, --help, and --clear', () => {
  assert.deepEqual(parseJarvisCli('jarvis --exec "play lo-fi on youtube"'), {
    kind: 'exec',
    command: 'play lo-fi on youtube',
  });
  assert.deepEqual(parseJarvisCli('jarvis --status hardware'), {
    kind: 'status',
    target: 'hardware',
  });
  assert.deepEqual(parseJarvisCli('jarvis --app whatsapp --send "Hello"'), {
    kind: 'app_send',
    app: 'whatsapp',
    recipient: undefined,
    message: 'Hello',
  });
  assert.deepEqual(parseJarvisCli('jarvis --app whatsapp --to "Mom" --send "Reached home"'), {
    kind: 'app_send',
    app: 'whatsapp',
    recipient: 'Mom',
    message: 'Reached home',
  });
  assert.deepEqual(parseJarvisCli('jarvis --help'), { kind: 'help' });
  assert.deepEqual(parseJarvisCli('clear'), { kind: 'clear' });
  assert.deepEqual(parseJarvisCli('open youtube'), { kind: 'raw', command: 'open youtube' });
});
