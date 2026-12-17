export interface Config {
  port: number;
  clickhouseUrl: string;
  clickhouseUser: string;
  clickhousePassword: string;
  clickhouseDb: string;
  ingestToken: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    clickhouseUrl: env.CLICKHOUSE_URL ?? "http://localhost:8123",
    clickhouseUser: env.CLICKHOUSE_USER ?? "portal",
    clickhousePassword: env.CLICKHOUSE_PASSWORD ?? "portal",
    clickhouseDb: env.CLICKHOUSE_DB ?? "portal",
    ingestToken: env.INGEST_TOKEN ?? "portal-dev",
  };
}
