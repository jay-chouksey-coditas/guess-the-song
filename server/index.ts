import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const { port } = loadConfig(process.env);
const app = await buildApp({ logger: true });
await app.listen({ port, host: '0.0.0.0' });
