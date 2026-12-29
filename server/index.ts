import { buildApp } from './app.js';
import { listenHost, loadConfig } from './config.js';

const { port } = loadConfig(process.env);
const app = await buildApp({ logger: true });
await app.listen({ port, host: listenHost(process.env) });
