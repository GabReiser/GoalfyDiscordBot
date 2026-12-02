import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { logger } from './logger.js';

/**
 * Junta o backup vindo do ambiente: RESTORE_DB_BASE64, RESTORE_DB_BASE64_2, RESTORE_DB_BASE64_3…
 * (em ordem). Algumas hospedagens (ex.: Easypanel) cortam variáveis grandes (~100 KB), então o
 * backup pode ser dividido em partes.
 */
export function restoreValueFromEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const parts = Object.keys(env)
    .map((k) => /^RESTORE_DB_BASE64(?:_(\d+))?$/.exec(k))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ n: m[1] ? Number(m[1]) : 1, value: env[m[0]] ?? '' }))
    .sort((a, b) => a.n - b.n);
  const joined = parts.map((p) => p.value.replace(/\s+/g, '')).join('');
  return joined || undefined;
}

/**
 * Restaura o banco a partir do backup no ambiente (bot.db compactado com gzip, em base64), para
 * hospedagens sem acesso ao disco (ex.: Easypanel sem SSH). Só grava se o banco ainda não existir:
 * nunca sobrescreve dados. Depois de restaurar, apague as variáveis.
 */
export function restoreDatabase(path: string, base64: string | undefined): 'restored' | 'skipped' | 'none' {
  if (!base64) return 'none';
  if (existsSync(path)) {
    logger.warn(`RESTORE_DB_BASE64 ignorada: ${path} já existe. Pode apagar a(s) variável(is).`);
    return 'skipped';
  }
  let raw: Buffer;
  try {
    raw = gunzipSync(Buffer.from(base64.replace(/\s+/g, ''), 'base64'));
  } catch (e) {
    throw new Error(`RESTORE_DB_BASE64 incompleta ou corrompida (${base64.length} caracteres): falta alguma parte? (${(e as Error).message})`);
  }
  if (raw.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') throw new Error('RESTORE_DB_BASE64 não é um banco SQLite (gzip + base64) válido.');
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.restoring`;
  writeFileSync(tmp, raw);
  renameSync(tmp, path);
  logger.info(`Banco restaurado do backup em ${path} (${raw.length} bytes). Apague RESTORE_DB_BASE64* do ambiente.`);
  return 'restored';
}
