export type Config = {
  port: number;
  databaseUrl: string | undefined;
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a whole number from 0 to 65535, got "${env.PORT}"`);
  }
  return { port, databaseUrl: env.DATABASE_URL || undefined };
}
