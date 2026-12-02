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
import { restoreDatabase } from '../src/restore.js';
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
