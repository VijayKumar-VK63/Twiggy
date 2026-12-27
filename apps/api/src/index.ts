import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDataset } from "@twiggy/data";
import { buildApp } from "./app.js";
import { seedCatalogIfEmpty } from "./catalog.js";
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

let dataset: ReturnType<typeof loadDataset> | null = null;
try {
  dataset = loadDataset();
} catch {
  app.log.warn("Catalog is empty: fixtures are missing; starting anyway.");
}
if (dataset) {
  const seeded = seedCatalogIfEmpty(db, dataset.restaurants, dataset.dishes);
  app.log.info(
    seeded
      ? `Catalog seeded: ${dataset.restaurants.length} restaurants, ${dataset.dishes.length} dishes`
      : "Catalog already populated; preserving current carts and orders.",
  );
}

const port = Number(process.env.PORT ?? 3000);

app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
