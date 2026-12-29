export type Config = {
  port: number;
  databaseUrl: string | undefined;
};

/** Without LAB_ENV this is someone's own machine, where DEV_USER_EMAIL may sign anyone in. */
export function listenHost(env: NodeJS.ProcessEnv): string {
  return env.LAB_ENV === undefined ? '127.0.0.1' : '0.0.0.0';
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a whole number from 0 to 65535, got "${env.PORT}"`);
  }
  return { port, databaseUrl: env.DATABASE_URL || undefined };
}
