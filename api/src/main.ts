import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { clickhouseStore } from "./db.js";

const cfg = loadConfig();
const store = clickhouseStore(cfg);
const { server } = await buildApp(cfg, store);

const stop = async () => {
  await server.close();
  await store.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

await server.listen({ host: "0.0.0.0", port: cfg.port });
