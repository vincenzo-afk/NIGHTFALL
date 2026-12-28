import { env } from "./config";
import { createGameServer } from "./app";
import { logger } from "./logger";

const server = createGameServer();
server.http.listen(env.port, () => logger.info({ port: env.port }, "NIGHTFALL server listening"));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void server.close().then(() => process.exit(0)));
}
