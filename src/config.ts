import { z } from 'zod';
import { TOPIC_STATUS, type TopicStatus } from './process.js';

try {
  process.loadEnvFile();
} catch {
  // Sem .env: variáveis vêm do ambiente (Docker, PM2, etc.)
}

const csv = z
  .string()
  .optional()
  .transform((s) =>
    (s ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  );

const optional = z
  .string()
  .optional()
  .transform((s) => (s?.trim() ? s.trim() : undefined));

/**
 * Nome da tag do fórum para cada status do tópico, no formato
 * `triage=Pendente;waiting=;card=Card Criado;resolved=Resolvido;rejected=Não Procede`.
 * Status omitido usa o nome padrão; status com valor vazio não aplica tag.
 */
const statusTags = z
  .string()
  .optional()
  .transform((s, ctx) => {
    const tags: Record<TopicStatus, string | undefined> = Object.fromEntries(
      Object.entries(TOPIC_STATUS).map(([k, v]) => [k, v.tag]),
    ) as Record<TopicStatus, string>;
    for (const pair of (s ?? '').split(';').map((p) => p.trim()).filter(Boolean)) {
      const [key = '', ...rest] = pair.split('=');
      const status = key.trim() as TopicStatus;
      if (!(status in TOPIC_STATUS)) {
        ctx.addIssue({ code: 'custom', message: `status "${key.trim()}" desconhecido; use ${Object.keys(TOPIC_STATUS).join(', ')}` });
        continue;
      }
      tags[status] = rest.join('=').trim() || undefined;
    }
    return tags;
  });

const goalfySchema = z.object({
  GOALFY_TOKEN: z.string().min(1, 'GOALFY_TOKEN é obrigatório'),
  GOALFY_API_URL: z.url().default('https://api.goalfy.com.br/api'),
  GOALFY_APP_URL: z.url().default('https://app.goalfy.com.br'),
  GOALFY_BOARD_ID: optional,
  GOALFY_MODEL_ID: optional,
  GOALFY_FIELD_TITLE: optional,
  GOALFY_FIELD_DESCRIPTION: optional,
  GOALFY_FIELD_EXPECTED_RESULT: optional,
  GOALFY_FIELD_FRONT: optional,
  GOALFY_FIELD_TYPE: optional,
  GOALFY_FIELD_MODULE: optional,
  GOALFY_FIELD_ORIGIN: optional,
  GOALFY_FIELD_CLIENT: optional,
  GOALFY_FIELD_SEVERITY: optional,
  GOALFY_FIELD_DISCORD_LINK: optional,
  GOALFY_FIELD_TICKET_LINK: optional,
  GOALFY_FIELD_REQUESTER: optional,
  GOALFY_FIELD_ATTACHMENTS: optional,
  GOALFY_DONE_PHASES: csv,
  /** Opcional: e-mails de quem pode ser escolhido como responsável (padrão: todos os membros do board). */
  GOALFY_RESPONSIBLES: csv,
  /**
   * Opcional: fases (nome ou ID) em que a triagem pode abrir o card, além da inicial.
   * Fases com "permitir criar card direto" ligado na Goalfy já entram sozinhas.
   */
  GOALFY_CREATE_PHASES: csv,
});

/** IDs do Discord ("snowflakes") são só dígitos; pega o erro comum de colar o token no lugar do ID. */
const SNOWFLAKE = /^\d{17,21}$/;
const snowflake = (name: string, where: string) =>
  z.string().trim().regex(SNOWFLAKE, `${name} deve ser um ID numérico (${where}). Não cole o token aqui.`);
const snowflakes = (name: string) =>
  csv.refine((ids) => ids.every((id) => SNOWFLAKE.test(id)), `${name} deve conter IDs numéricos separados por vírgula`);

const botSchema = goalfySchema.extend({
  DISCORD_TOKEN: z
    .string()
    .trim()
    .min(1, 'DISCORD_TOKEN é obrigatório')
    .refine((t) => t.split('.').length === 3, 'DISCORD_TOKEN parece inválido: o token do bot tem 3 partes separadas por ponto (Bot → Reset Token)'),
  DISCORD_CLIENT_ID: snowflake('DISCORD_CLIENT_ID', 'General Information → Application ID'),
  DISCORD_GUILD_ID: snowflake('DISCORD_GUILD_ID', 'clique direito no servidor → Copiar ID'),
  DISCORD_FORUM_CHANNEL_IDS: snowflakes('DISCORD_FORUM_CHANNEL_IDS'),
  DISCORD_TRIAGE_ROLE_IDS: snowflakes('DISCORD_TRIAGE_ROLE_IDS'),
  DISCORD_TRIAGE_CHANNEL_ID: optional.refine((v) => v === undefined || SNOWFLAKE.test(v), 'DISCORD_TRIAGE_CHANNEL_ID deve ser um ID numérico'),
  DISCORD_LOG_CHANNEL_ID: optional.refine((v) => v === undefined || SNOWFLAKE.test(v), 'DISCORD_LOG_CHANNEL_ID deve ser um ID numérico'),
  DISCORD_CHANGELOG_CHANNEL_ID: optional.refine((v) => v === undefined || SNOWFLAKE.test(v), 'DISCORD_CHANGELOG_CHANNEL_ID deve ser um ID numérico'),
  DISCORD_UPDATES_CHANNEL_ID: optional.refine((v) => v === undefined || SNOWFLAKE.test(v), 'DISCORD_UPDATES_CHANNEL_ID deve ser um ID numérico'),
  DISCORD_DEV_UPDATES_CHANNEL_ID: optional.refine((v) => v === undefined || SNOWFLAKE.test(v), 'DISCORD_DEV_UPDATES_CHANNEL_ID deve ser um ID numérico'),
  DISCORD_STATUS_TAGS: statusTags,
  STALE_TOPIC_HOURS: z.coerce.number().min(0).default(24),
  GOALFY_BOARD_ID: z.string().min(1, 'GOALFY_BOARD_ID é obrigatório'),
  SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(120),
  WEBHOOK_PUBLIC_URL: z.url().optional().or(z.literal('').transform(() => undefined)),
  WEBHOOK_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  WEBHOOK_SECRET: optional,
  SYNC_COMMENTS: z.stringbool().default(true),
  ARCHIVE_ON_DONE: z.stringbool().default(true),
  DATABASE_PATH: z.string().default('data/bot.db'),
  /** Backup do banco (bot.db gzip + base64). Só é usado se DATABASE_PATH ainda não existir; apague depois. */
  RESTORE_DB_BASE64: optional,
});

export type GoalfyConfig = z.infer<typeof goalfySchema>;
export type BotConfig = z.infer<typeof botSchema>;

function parse<T extends z.ZodType>(schema: T): z.infer<T> {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
    console.error(`Configuração inválida:\n${issues}\n\nVeja o arquivo .env.example.`);
    process.exit(1);
  }
  return result.data;
}

export const loadGoalfyConfig = () => parse(goalfySchema);
export const loadBotConfig = () => parse(botSchema);
