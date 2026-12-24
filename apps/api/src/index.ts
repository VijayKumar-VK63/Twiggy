import { buildApp } from "./app.js";
import { openDb } from "./db.js";

const db = openDb();
const app = buildApp(db, { logger: true });

const port = Number(process.env.PORT ?? 3000);

app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
