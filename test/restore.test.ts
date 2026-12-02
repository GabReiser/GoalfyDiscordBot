/**
 * Restauração do banco por variável de ambiente (hospedagem sem acesso ao disco).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { restoreDatabase, restoreValueFromEnv } from '../src/restore.js';
import { Store } from '../src/store.js';

describe('restaurar banco', () => {
  const dir = mkdtempSync(join(tmpdir(), 'restore-'));
  const source = join(dir, 'origem.db');
  const db = new DatabaseSync(source);
  db.exec("CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO kv VALUES ('changelog:lastSentDay', '2026-11-16');");
  db.close();

  it('grava o banco quando ainda não existe e não sobrescreve depois', () => {
    const target = join(dir, 'data', 'bot.db');
    const b64 = gzipSync(readFileSync(source)).toString('base64');
    assert.equal(restoreDatabase(target, b64), 'restored');
    assert.equal(new Store(target).get('changelog:lastSentDay'), '2026-11-16');
    assert.equal(restoreDatabase(target, b64), 'skipped');
    assert.equal(restoreDatabase(target, undefined), 'none');
  });

  it('recusa conteúdo que não é SQLite', () => {
    assert.throws(() => restoreDatabase(join(dir, 'x.db'), gzipSync(Buffer.from('não é banco')).toString('base64')), /SQLite/);
  });
});

describe('backup dividido em partes no ambiente', () => {
  it('junta RESTORE_DB_BASE64, _2, _3… na ordem numérica, ignorando espaços', () => {
    const env = { RESTORE_DB_BASE64: 'AA AA', RESTORE_DB_BASE64_10: 'ZZ', RESTORE_DB_BASE64_3: 'CC', RESTORE_DB_BASE64_2: 'BB\n', OUTRA: 'x' };
    assert.equal(restoreValueFromEnv(env), 'AAAABBCCZZ');
    assert.equal(restoreValueFromEnv({}), undefined);
  });

  it('parte faltando: erro claro em vez de banco corrompido', () => {
    const dir = mkdtempSync(join(tmpdir(), 'restore-'));
    const full = gzipSync(Buffer.from('SQLite format 3\0'.padEnd(5000, 'x'))).toString('base64');
    assert.throws(() => restoreDatabase(join(dir, 'z.db'), full.slice(0, Math.floor(full.length / 2))), /incompleta|SQLite/);
  });
});
