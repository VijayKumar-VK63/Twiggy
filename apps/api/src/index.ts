import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDataset } from "@twiggy/data";
import { buildApp } from "./app.js";
import { seedCatalog } from "./catalog.js";
import { openDb } from "./db.js";

const rootEnvPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../.env",
);
const envPath = existsSync(rootEnvPath) ? rootEnvPath : ".env";
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const db = openDb();
const app = buildApp(db, { logger: true });

if (!process.env.TWIGGY_DATA_DIR) {
  process.env.TWIGGY_DATA_DIR = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../../packages/data/fixtures",
  );
}

try {
  const { restaurants, dishes } = loadDataset();
  seedCatalog(db, restaurants, dishes);
  app.log.info(
    `Catalog seeded: ${restaurants.length} restaurants, ${dishes.length} dishes`,
  );
} catch {
  app.log.warn("Catalog is empty: fixtures are missing; starting anyway.");
}

const port = Number(process.env.PORT ?? 3000);

app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
