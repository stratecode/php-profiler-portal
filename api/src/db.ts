import { createClient } from "@clickhouse/client";
import type { Config } from "./config.js";

export interface Store {
  query<T = Record<string, unknown>>(sql: string, params?: Record<string, unknown>): Promise<T[]>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export function clickhouseStore(cfg: Config): Store {
  const ch = createClient({
    url: cfg.clickhouseUrl,
    username: cfg.clickhouseUser,
    password: cfg.clickhousePassword,
    database: cfg.clickhouseDb,
    request_timeout: 30_000,
    clickhouse_settings: {
      output_format_json_quote_64bit_integers: 0,
      max_execution_time: 25,
    },
  });
  return {
    async query<T>(sql: string, params: Record<string, unknown> = {}) {
      const rs = await ch.query({ query: sql, query_params: params, format: "JSONEachRow" });
      return rs.json<T>();
    },
    async ping() {
      return (await ch.ping()).success;
    },
    close: () => ch.close(),
  };
}
