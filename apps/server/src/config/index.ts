import { loadConfig } from "@nightfall/config";

/** Validated once at boot; an invalid config file prevents the server starting. */
export const config = loadConfig();

export const env = {
  port: Number(process.env.PORT ?? 3001),
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173").split(",").map((o) => o.trim()),
};
