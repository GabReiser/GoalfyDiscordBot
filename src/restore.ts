import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { logger } from './logger.js';

/**
 * Restaura o banco a partir de RESTORE_DB_BASE64 (bot.db compactado com gzip, em base64), para
 * hospedagens sem acesso ao disco (ex.: Easypanel sem SSH). Só grava se o banco ainda não existir:
 * nunca sobrescreve dados. Depois de restaurar, apague a variável.
 */
export function restoreDatabase(path: string, base64: string | undefined): 'restored' | 'skipped' | 'none' {
  if (!base64) return 'none';
  if (existsSync(path)) {
    logger.warn(`RESTORE_DB_BASE64 ignorada: ${path} já existe. Pode apagar a variável.`);
    return 'skipped';
  }
  const raw = gunzipSync(Buffer.from(base64.replace(/\s+/g, ''), 'base64'));
  if (raw.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') throw new Error('RESTORE_DB_BASE64 não é um banco SQLite (gzip + base64) válido.');
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.restoring`;
  writeFileSync(tmp, raw);
  renameSync(tmp, path);
  logger.info(`Banco restaurado do backup em ${path} (${raw.length} bytes). Apague RESTORE_DB_BASE64 do ambiente.`);
  return 'restored';
}
