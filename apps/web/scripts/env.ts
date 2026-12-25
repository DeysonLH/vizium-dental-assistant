// Carga .env.local (como hace Next.js) para que los scripts usen la misma base que la app.
import fs from "node:fs";
if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
