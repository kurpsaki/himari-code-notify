#!/usr/bin/env node
// =============================================================================
// scripts/test.mjs
// -----------------------------------------------------------------------------
// notify.mjs の簡易テストランナー。
// Node.js 標準モジュールのみで実装 (外部テストフレームワーク不要)。
//
// 検証するシナリオ (Stage 2 要件):
//   1. VOICEVOX なし + 環境変数なし                → 同梱 WAV で鳴る (exit 0)
//   2. VOICEVOX なし + ZUNDAMON_USE_VOICEVOX=1     → フォールバック (exit 0)
//   3. VOICEVOX あり + ZUNDAMON_USE_VOICEVOX=1     → リアルタイム生成 (exit 0)
//   4. phrases.json あり/なしでフレーズが切り替わる
//   5. 未知のイベント / 壊れた phrases.json でも落ちない
//
// いずれのケースでも notify.mjs は exit 0 で終わる必要がある。
//
// 注: テスト中は ZUNDAMON_DRY_RUN=1 を指定して実際の再生/通知をスキップする。
//     (VOICEVOX 合成や設定読み込みのロジックは一通り走る)
//
// 使い方:
//   node scripts/test.mjs
// =============================================================================

import { execFile, spawnSync } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const notifyScript = path.join(repoRoot, '.claude', 'hooks', 'notify.mjs');
const runFile = promisify(execFile);

// 個人の phrases.json、外部の合成先、実際の通知のロックには触れない。
const testRoot = mkdtempSync(path.join(os.tmpdir(), 'himari-tests-'));
process.once('exit', () => rmSync(testRoot, { recursive: true, force: true }));
const baseEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^ZUNDAMON_/i.test(k))),
  HOME: testRoot, USERPROFILE: testRoot,
  TMPDIR: testRoot, TMP: testRoot, TEMP: testRoot,
  ZUNDAMON_DRY_RUN: '1',
  ZUNDAMON_DEBUG: '1',
  ZUNDAMON_COOLDOWN_MS: '0',
};

// -----------------------------------------------------------------------------
// カラー出力 (TTY のときだけ)
// -----------------------------------------------------------------------------
const useColor = process.stdout.isTTY;
const c = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = c('32');
const red = c('31');
const yellow = c('33');
const dim = c('2');
const bold = c('1');

// -----------------------------------------------------------------------------
// テストフレームワーク (超最小)
// -----------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write(`  ${green('✓')} ${name}\n`);
  } catch (e) {
    failed++;
    failures.push({ name, error: e });
    process.stdout.write(`  ${red('✗')} ${name}\n`);
    process.stdout.write(`    ${dim(e.message)}\n`);
  }
}

function skip(name, reason) {
  process.stdout.write(`  ${yellow('○')} ${name} ${dim(`(${reason})`)}\n`);
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertIncludes(haystack, needle, label) {
  if (!String(haystack).includes(needle)) {
    throw new Error(
      `${label}: expected to include ${JSON.stringify(needle)}\n    got: ${JSON.stringify(String(haystack).slice(0, 400))}`
    );
  }
}

// -----------------------------------------------------------------------------
// notify.mjs を子プロセスで実行するヘルパ
// -----------------------------------------------------------------------------

/**
 * notify.mjs を spawn して結果を返す。
 * テストは ZUNDAMON_DRY_RUN=1 を既定で付けるので、実際には音は鳴らない。
 * stdin には疑似 hook payload を流し込む。
 */
function runNotify(event, envOverrides = {}, opts = {}) {
  const env = { ...baseEnv, ...envOverrides };
  const args = event === undefined ? [notifyScript] : [notifyScript, event];
  const result = spawnSync(process.execPath, args, {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    input: opts.input ?? JSON.stringify({ hook_event_name: event }),
    timeout: opts.timeout ?? 30000,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error,
  };
}

// 実エンジンが無い環境でも HTTP リクエスト、応答検証、一時ファイルの寿命を確認する。
async function testVoicevoxResponses() {
  const wav = readFileSync(path.join(repoRoot, 'assets', 'done.wav'));
  const requests = [];
  let audioQuery = '{"speedScale":1}';
  let synthesis = () => wav;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    requests.push(url);
    req.resume();
    if (url.pathname === '/version') return res.end('"test"');
    if (url.pathname === '/audio_query') return res.end(audioQuery);
    if (url.pathname === '/synthesis') return res.end(synthesis());
    res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = `http://127.0.0.1:${server.address().port}`;
  const tmp = mkdtempSync(path.join(testRoot, 'voicevox-'));
  const env = {
    ...baseEnv, TMPDIR: tmp, TEMP: tmp, TMP: tmp,
    ZUNDAMON_USE_VOICEVOX: '1', ZUNDAMON_VOICEVOX_HOST: host,
  };
  const notify = () => runFile(process.execPath, [notifyScript, 'Notification'], {
    env, timeout: 15000,
  });
  try {
    await test('Local VOICEVOX receives phrase and speaker, temporary audio is removed', async () => {
      const { stderr } = await notify();
      assert.deepEqual(requests.map(u => u.pathname), ['/audio_query', '/synthesis']);
      assert.equal(requests[0].searchParams.get('text'), '確認が必要よ。');
      assert.ok(requests.every(u => u.searchParams.get('speaker') === '14'));
      assert.match(stderr, /voicevox synth OK/);
      assert.deepEqual(readdirSync(tmp), []);
    });

    await test('Invalid or oversized audio queries never reach synthesis', async () => {
      try {
        for (audioQuery of ['invalid JSON', '[]', ' '.repeat(1024 * 1024) + '{}']) {
          requests.length = 0;
          const { stderr } = await notify();
          assert.match(stderr, /audio=.*attention\.wav/);
          assert.deepEqual(requests.map(u => u.pathname), ['/audio_query']);
        }
      } finally {
        audioQuery = '{"speedScale":1}';
      }
    });

    await test('Empty, non-WAV and incomplete synthesis fall back to bundled audio', async () => {
      for (const response of ['', '<html>unavailable</html>'.repeat(3), wav.subarray(0, 64)]) {
        synthesis = () => response;
        const { stderr } = await notify();
        assert.match(stderr, /VOICEVOX synth failed/);
        assert.match(stderr, /audio=.*attention\.wav/);
        assert.deepEqual(readdirSync(tmp), []);
      }
    });

    await test('Worker removes the temporary WAV even when playback command is missing', async () => {
      const emptyBin = mkdtempSync(path.join(testRoot, 'empty-bin-'));
      const tmp2 = mkdtempSync(path.join(testRoot, 'voicevox-worker-'));
      const env2 = {
        ...env, TMPDIR: tmp2, TEMP: tmp2, TMP: tmp2,
        ZUNDAMON_DRY_RUN: '0', ZUNDAMON_COOLDOWN_MS: '0', PATH: emptyBin,
      };
      requests.length = 0;
      audioQuery = '{"speedScale":1}';
      synthesis = () => wav;
      await runFile(process.execPath, [notifyScript, 'Notification'], { env: env2, timeout: 15000 });
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && readdirSync(tmp2).length > 0) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.deepEqual(readdirSync(tmp2), []);
    });

    if (process.platform !== 'win32' && spawnSync('bash', ['-c', 'command -v curl']).status === 0) {
      await test('Voice generation preserves all three originals if the last WAV is invalid', async () => {
        const scripts = path.join(tmp, 'scripts');
        const assets = path.join(tmp, 'assets');
        mkdirSync(scripts);
        mkdirSync(assets);
        const files = ['attention.wav', 'done.wav', 'subagent_done.wav'];
        for (const file of files) writeFileSync(path.join(assets, file), file);
        const script = path.join(scripts, 'generate-voices.sh');
        copyFileSync(path.join(here, 'generate-voices.sh'), script);
        const generate = () => runFile('bash', [script], {
          env: { ...env, VOICEVOX_HOST: host, SPEAKER_ID: '14', NO_PROXY: '127.0.0.1' },
          timeout: 15000,
        });
        let count = 0;
        synthesis = () => ++count === 3 ? wav.subarray(0, 64) : wav;
        await assert.rejects(generate());
        assert.equal(count, 3);
        assert.deepEqual(readdirSync(assets).sort(), files);
        for (const file of files) assert.equal(readFileSync(path.join(assets, file), 'utf8'), file);
        synthesis = () => wav;
        await generate();
        assert.deepEqual(readdirSync(assets).sort(), files);
        for (const file of files) assert.deepEqual(readFileSync(path.join(assets, file)), wav);
        assert.deepEqual(readdirSync(tmp).sort(), ['assets', 'scripts']);
      });
    }
  } finally {
    server.close();
  }
}

/** VOICEVOX が起動しているかチェック (タイムアウト 1.5 秒) */
function isVoicevoxRunning() {
  return new Promise((resolve) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port: 50021,
        path: '/version',
        method: 'GET',
        timeout: 1500,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

/** 一時的な HOME ディレクトリを作って phrases.json を配置する */
function withTempHome(phrasesJson) {
  const tmpHome = mkdtempSync(path.join(testRoot, 'home-'));
  if (phrasesJson !== undefined) {
    const configDir = path.join(tmpHome, '.config', 'himari-code-notify');
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      path.join(configDir, 'phrases.json'),
      typeof phrasesJson === 'string' ? phrasesJson : JSON.stringify(phrasesJson)
    );
  }
  return tmpHome;
}

function cleanupTempHome(tmpHome) {
  try {
    rmSync(tmpHome, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

// -----------------------------------------------------------------------------
// メイン
// -----------------------------------------------------------------------------

async function main() {
  process.stdout.write(`\n${bold('himari-code-notify')} tests\n\n`);

  if (!existsSync(notifyScript)) {
    process.stdout.write(red(`notify.mjs not found: ${notifyScript}\n`));
    process.exit(1);
  }

  // ---------------------------------------------------------------------------
  // 基本: デフォルト挙動
  // ---------------------------------------------------------------------------
  process.stdout.write(`${bold('[1] Default behavior (no env, no config)')}\n`);

  await test('Stop event exits 0', () => {
    const r = runNotify('Stop');
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(r.stderr, 'event=Stop', 'debug output');
  });

  await test('Notification event exits 0', () => {
    const r = runNotify('Notification');
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(r.stderr, 'event=Notification', 'debug output');
  });

  await test('SubagentStop event exits 0', () => {
    const r = runNotify('SubagentStop');
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(r.stderr, 'event=SubagentStop', 'debug output');
  });

  await test('Unknown event falls back to Stop', () => {
    const r = runNotify('BogusEvent');
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(r.stderr, 'unknown event: BogusEvent', 'fallback log');
    assertIncludes(r.stderr, 'event=Stop', 'normalized event');
  });

  await test('Inherited property names also fall back to Stop', () => {
    for (const event of ['constructor', '__proto__', 'toString']) {
      const r = runNotify(event);
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'event=Stop phrase=', 'normalized event');
      assertIncludes(r.stderr, 'done.wav', 'actual audio selection');
    }
  });

  await test('Default uses bundled WAV when available', () => {
    const r = runNotify('Stop');
    assertEqual(r.status, 0, 'exit code');
    // audio path should point to assets/done.wav (not a temp file)
    assertIncludes(r.stderr, 'done.wav', 'fallback audio path');
  });

  // ---------------------------------------------------------------------------
  // VOICEVOX モード
  // ---------------------------------------------------------------------------
  process.stdout.write(`\n${bold('[2] VOICEVOX realtime mode')}\n`);

  await test('ZUNDAMON_USE_VOICEVOX=1 with engine DOWN falls back to assets', () => {
    const r = runNotify('Stop', {
      ZUNDAMON_USE_VOICEVOX: '1',
      // 誰も聞いていないポートを指定してわざと接続失敗させる
      ZUNDAMON_VOICEVOX_HOST: 'http://127.0.0.1:1',
    });
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(r.stderr, 'VOICEVOX synth failed', 'failure log');
    assertIncludes(r.stderr, 'done.wav', 'fell back to bundled asset');
  });

  await testVoicevoxResponses();

  const voicevoxUp = await isVoicevoxRunning();
  if (voicevoxUp) {
    await test('ZUNDAMON_USE_VOICEVOX=1 with engine UP generates temp WAV', () => {
      const r = runNotify('Stop', {
        ZUNDAMON_USE_VOICEVOX: '1',
      });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'voicevox synth OK', 'synth marker');
      assertIncludes(r.stderr, 'temp file removed', 'temp file cleanup');
    });

    await test('ZUNDAMON_USE_VOICEVOX=1 uses resolved phrase as text', () => {
      const r = runNotify('Notification', {
        ZUNDAMON_USE_VOICEVOX: '1',
      });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, '確認が必要よ', 'Notification default phrase');
    });
  } else {
    skip(
      'ZUNDAMON_USE_VOICEVOX=1 with engine UP generates temp WAV',
      'VOICEVOX not running on 127.0.0.1:50021'
    );
    skip(
      'ZUNDAMON_USE_VOICEVOX=1 uses resolved phrase as text',
      'VOICEVOX not running'
    );
  }

  // ---------------------------------------------------------------------------
  // phrases.json 設定ファイル
  // ---------------------------------------------------------------------------
  process.stdout.write(`\n${bold('[3] phrases.json config file')}\n`);

  await test('Missing phrases.json → uses defaults', () => {
    const tmpHome = withTempHome(undefined);
    try {
      const r = runNotify('Stop', { HOME: tmpHome, USERPROFILE: tmpHome });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, '作業が完了したわ。', 'default phrase');
      assertIncludes(r.stderr, 'speaker=14', 'default speaker');
    } finally {
      cleanupTempHome(tmpHome);
    }
  });

  await test('Valid phrases.json overrides phrase and speaker', () => {
    const tmpHome = withTempHome({
      speakerId: 1,
      stop: 'テストフレーズだよ',
      notification: '呼んでほしいわ',
      subagentStop: '下請け完了よ',
    });
    try {
      const r = runNotify('Stop', { HOME: tmpHome, USERPROFILE: tmpHome });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'テストフレーズだよ', 'overridden phrase');
      assertIncludes(r.stderr, 'speaker=1', 'overridden speaker');
      assertIncludes(r.stderr, 'user config loaded', 'config load log');
    } finally {
      cleanupTempHome(tmpHome);
    }
  });

  await test('phrases.json overrides per-event phrases', () => {
    const tmpHome = withTempHome({
      notification: 'えらいこっちゃやわ',
    });
    try {
      const r = runNotify('Notification', {
        HOME: tmpHome,
        USERPROFILE: tmpHome,
      });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'えらいこっちゃやわ', 'Notification phrase');
    } finally {
      cleanupTempHome(tmpHome);
    }
  });

  await test('Broken phrases.json → warning + fallback to defaults', () => {
    const tmpHome = withTempHome('this is {{ broken json');
    try {
      const r = runNotify('Stop', { HOME: tmpHome, USERPROFILE: tmpHome });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'WARN', 'warning emitted');
      assertIncludes(r.stderr, 'failed to parse user config', 'parse error log');
      assertIncludes(r.stderr, '作業が完了したわ。', 'fallback phrase');
    } finally {
      cleanupTempHome(tmpHome);
    }
  });

  await test('ZUNDAMON_SPEAKER_ID overrides default speaker when no config', () => {
    const tmpHome = withTempHome(undefined);
    try {
      const r = runNotify('Stop', {
        HOME: tmpHome,
        USERPROFILE: tmpHome,
        ZUNDAMON_SPEAKER_ID: '7',
      });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'speaker=7', 'env-overridden speaker');
    } finally {
      cleanupTempHome(tmpHome);
    }
  });

  await test('phrases.json.speakerId wins over ZUNDAMON_SPEAKER_ID', () => {
    const tmpHome = withTempHome({ speakerId: 1 });
    try {
      const r = runNotify('Stop', {
        HOME: tmpHome,
        USERPROFILE: tmpHome,
        ZUNDAMON_SPEAKER_ID: '7',
      });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'speaker=1', 'config-overridden speaker');
    } finally {
      cleanupTempHome(tmpHome);
    }
  });

  // ---------------------------------------------------------------------------
  // UserApproval (論理イベント: 同梱 WAV なし)
  // ---------------------------------------------------------------------------
  process.stdout.write(`\n${bold('[4] UserApproval logical event')}\n`);

  await test('UserApproval event exits 0 with default phrase', () => {
    const r = runNotify('UserApproval');
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(r.stderr, 'event=UserApproval', 'event normalized');
    assertIncludes(r.stderr, '許可が必要よ。', 'default phrase');
  });

  await test('UserApproval has no bundled WAV (logical event only)', () => {
    const r = runNotify('UserApproval');
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(
      r.stderr,
      'no bundled audio for event=UserApproval',
      'logical event log'
    );
    assertIncludes(r.stderr, 'audio=<none>', 'no audio path resolved');
  });

  await test('phrases.json userApproval overrides phrase', () => {
    const tmpHome = withTempHome({
      userApproval: 'ちょっと許可してほしいわ',
    });
    try {
      const r = runNotify('UserApproval', {
        HOME: tmpHome,
        USERPROFILE: tmpHome,
      });
      assertEqual(r.status, 0, 'exit code');
      assertIncludes(r.stderr, 'ちょっと許可してほしいわ', 'overridden phrase');
      assertIncludes(r.stderr, 'user config loaded', 'config load log');
    } finally {
      cleanupTempHome(tmpHome);
    }
  });

  // ---------------------------------------------------------------------------
  // 堅牢性
  // ---------------------------------------------------------------------------
  process.stdout.write(`\n${bold('[5] Robustness')}\n`);

  await test('No arguments → defaults to Stop, exits 0', () => {
    const r = runNotify(undefined);
    assertEqual(r.status, 0, 'exit code');
    assertIncludes(r.stderr, 'event=Stop phrase=', 'default event');
    assert.doesNotMatch(r.stderr, /unknown event/);
  });

  await test('Empty stdin → still exits 0', () => {
    const result = runNotify('Stop', {}, { input: '' });
    assertEqual(result.status, 0, 'exit code');
    assertIncludes(result.stderr, 'done.wav', 'audio selection');
  });

  await test('Invalid numeric settings are not partially parsed', () => {
    const r = runNotify('Stop', {
      ZUNDAMON_COOLDOWN_MS: '0ms', ZUNDAMON_SPEAKER_ID: '7abc',
    });
    assertIncludes(r.stderr, 'WARN: ZUNDAMON_COOLDOWN_MS', 'invalid cooldown');
    assertIncludes(r.stderr, 'WARN: ZUNDAMON_SPEAKER_ID', 'invalid speaker');
    assertIncludes(r.stderr, 'speaker=14', 'default speaker');
  });

  // ---------------------------------------------------------------------------
  // 連打抑制 (クールダウン)
  // ---------------------------------------------------------------------------
  process.stdout.write(`\n${bold('[6] Cooldown (anti-repeat)')}\n`);

  function cooldownEnv(ms = '60000') {
    const tmp = mkdtempSync(path.join(testRoot, 'cooldown-'));
    return { TMPDIR: tmp, TEMP: tmp, TMP: tmp, ZUNDAMON_COOLDOWN_MS: ms };
  }

  await test('Rapid same event within cooldown → 2nd is skipped', () => {
    const env = cooldownEnv();
    const first = runNotify('Notification', env);
    assertEqual(first.status, 0, '1st exit code');
    assertIncludes(first.stderr, 'dry-run', '1st should run playback logic');
    const second = runNotify('Notification', env);
    assertEqual(second.status, 0, '2nd exit code');
    assertIncludes(second.stderr, 'skipped by cooldown', '2nd should be skipped');
  });

  await test('Different event is not blocked by another event cooldown', () => {
    const env = cooldownEnv();
    runNotify('Notification', env);
    const other = runNotify('Stop', env);
    assertIncludes(other.stderr, 'dry-run', 'Stop should still run');
  });

  await test('ZUNDAMON_COOLDOWN_MS=0 disables cooldown', () => {
    const env = cooldownEnv('0');
    runNotify('Notification', env);
    const second = runNotify('Notification', env);
    assertIncludes(second.stderr, 'dry-run', '2nd should still run when disabled');
    assert.deepEqual(readdirSync(env.TMPDIR), []);
  });

  await test('Concurrent hooks admit one notification on startup, expiry and crash recovery', async () => {
    const env = { ...baseEnv, ...cooldownEnv() };
    for (let round = 0; round < 3; round++) {
      const results = await Promise.all(Array.from({ length: 6 }, () =>
        runFile(process.execPath, [notifyScript, 'Stop'], { env, timeout: 10000 })
      ));
      assert.equal(results.filter(r => r.stderr.includes('dry-run: skipping')).length, 1);
      assert.equal(results.filter(r => r.stderr.includes('skipped by cooldown')).length, 5);
      const locks = readdirSync(env.TMPDIR);
      assert.equal(locks.length, 1);
      const lock = path.join(env.TMPDIR, locks[0]);
      const past = new Date(Date.now() - 120000);
      utimesSync(lock, past, past);
      if (round === 1) {
        for (const suffix of ['.pending', '.pending.retry']) {
          writeFileSync(lock + suffix, '');
          utimesSync(lock + suffix, past, past);
        }
      }
    }
  });

  await test('A stale pending file or a clock rollback does not silence the hook', () => {
    const env = cooldownEnv();
    runNotify('Stop', env);
    const [name] = readdirSync(env.TMPDIR);
    const lock = path.join(env.TMPDIR, name);
    const past = new Date(Date.now() - 120000);
    const future = new Date(Date.now() + 120000);
    utimesSync(lock, future, future);
    writeFileSync(lock + '.pending', '');
    utimesSync(lock + '.pending', past, past);
    assert.match(runNotify('Stop', env).stderr, /dry-run: skipping/);
    assert.deepEqual(readdirSync(env.TMPDIR), [name]);
    assert.match(runNotify('Stop', env).stderr, /skipped by cooldown/);
  });

  if (process.platform !== 'win32') {
    await test('A dry run never suppresses a real hook, including Codex JSON on cooldown', () => {
      const env = cooldownEnv();
      assert.match(runNotify('Stop', env).stderr, /dry-run: skipping/);
      // PATH を空のディレクトリに限定し、OS の通知・音声コマンドは実行しない。
      const options = {
        env: { ...baseEnv, ...env, PATH: env.TMPDIR, ZUNDAMON_DRY_RUN: '0' },
        timeout: 10000, encoding: 'utf8',
      };
      const invoke = () => spawnSync(process.execPath, [notifyScript, 'Stop', '--codex'], options);
      const first = invoke();
      assert.match(first.stderr, /event=Stop phrase=/);
      assert.equal(first.stdout, '{}\n');
      const second = invoke();
      assert.match(second.stderr, /skipped by cooldown/);
      assert.equal(second.stdout, '{}\n');
    });
  }

  // 生成したコマンド自体を実行し、パス展開・イベント・標準出力まで確認する。
  if (process.platform !== 'win32' && spawnSync('bash', ['--version']).status === 0) {
    await test('Setup prints working hook JSON even in a path with spaces and shell characters', () => {
      const root = path.join(testRoot, '冥鳴 "ひまり" $HOME `echo test`');
      for (const file of ['scripts/setup.sh', 'examples/codex-hooks.json',
        '.claude/settings.json', '.claude/hooks/notify.mjs']) {
        mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        copyFileSync(path.join(repoRoot, file), path.join(root, file));
      }
      const env = { ...baseEnv, ZUNDAMON_ASSETS_DIR: path.join(repoRoot, 'assets') };
      for (const tool of ['codex', 'claude']) {
        const result = spawnSync('bash', [path.join(root, 'scripts/setup.sh'), `--${tool}-hooks`],
          { env, encoding: 'utf8', timeout: 10000 });
        assert.equal(result.status, 0, result.stderr);
        const { hooks } = JSON.parse(result.stdout);
        const permission = tool === 'codex' ? 'PermissionRequest' : 'Notification';
        assert.deepEqual(Object.keys(hooks).sort(), [permission, 'Stop', 'SubagentStop'].sort());
        for (const [event, groups] of Object.entries(hooks)) {
          const [{ type, command }] = groups[0].hooks;
          assert.equal(type, 'command');
          const r = spawnSync('bash', ['-c', command], {
            env, cwd: testRoot, input: JSON.stringify({ hook_event_name: event }),
            encoding: 'utf8', timeout: 10000,
          });
          assert.equal(r.status, 0, r.stderr);
          const expected = event === permission ? 'Notification' : event;
          assertIncludes(r.stderr, `event=${expected} phrase=`, 'event');
          assert.equal(r.stdout, tool === 'codex' ? '{}\n' : '');
        }
      }
    });
  }

  if (process.platform === 'darwin') {
    await test('Hook returns before playback finishes; detached player still runs', async () => {
      const dir = mkdtempSync(path.join(testRoot, 'stub-'));
      const bin = path.join(dir, 'bin');
      const logFile = path.join(dir, 'log');
      mkdirSync(bin);
      const stub = (name, body) => {
        const p = path.join(bin, name);
        writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      };
      // afplay の再生時間 (2 秒) を hook が待たないことを確かめる。
      // PATH をスタブ用に絞るため、sleep は絶対パスで呼ぶ。
      stub('afplay', '/bin/sleep 2 && printf "afplay %s\\n" "$*" >> "$HIMARI_TEST_LOG"');
      stub('osascript', 'printf "osascript %s\\n" "$*" >> "$HIMARI_TEST_LOG"');
      const env = {
        ...baseEnv, ...cooldownEnv(), ZUNDAMON_DRY_RUN: '0',
        PATH: bin, HIMARI_TEST_LOG: logFile,
      };
      const started = Date.now();
      const r = runNotify('Stop', env);
      const elapsed = Date.now() - started;
      assertEqual(r.status, 0, 'exit code');
      assert.ok(elapsed < 1500, `hook should not wait for audio (took ${elapsed}ms)`);
      let content = '';
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        try { content = readFileSync(logFile, 'utf8'); } catch {}
        if (content.includes('afplay ') && content.includes('osascript ')) break;
        await new Promise((res) => setTimeout(res, 100));
      }
      assertIncludes(content, 'afplay ', 'detached afplay ran');
      assertIncludes(content, 'osascript ', 'detached osascript ran');
    });
  }

  // ---------------------------------------------------------------------------
  // サマリ
  // ---------------------------------------------------------------------------
  process.stdout.write(
    `\n${bold('Results:')} ${green(`${passed} passed`)}, ${failed > 0 ? red(`${failed} failed`) : `${failed} failed`}\n\n`
  );

  if (failed > 0) {
    process.stdout.write(red('Failures:\n'));
    for (const f of failures) {
      process.stdout.write(`  - ${f.name}\n    ${f.error.message}\n`);
    }
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  process.stdout.write(red(`\ntest runner crashed: ${e.stack || e}\n`));
  process.exit(1);
});
