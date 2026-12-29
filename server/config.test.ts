import { describe, expect, it } from 'vitest';
import { listenHost, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('defaults to port 3000 and no database', () => {
    expect(loadConfig({})).toEqual({ port: 3000, databaseUrl: undefined });
  });

  it('reads PORT and DATABASE_URL', () => {
    expect(loadConfig({ PORT: '4100', DATABASE_URL: 'postgres://localhost/x' })).toEqual({
      port: 4100,
      databaseUrl: 'postgres://localhost/x',
    });
  });

  it.each(['abc', '-1', '70000', '30.5'])('refuses PORT=%s', (PORT) => {
    expect(() => loadConfig({ PORT })).toThrow(/PORT/);
  });
});

describe('loadConfig with blank values', () => {
  it('treats blank PORT and DATABASE_URL, as in a copied .env.example, as unset', () => {
    expect(loadConfig({ PORT: '', DATABASE_URL: '' })).toEqual({
      port: 3000,
      databaseUrl: undefined,
    });
  });
});

describe('listenHost', () => {
  it('listens on this machine only off the lab', () => {
    expect(listenHost({})).toBe('127.0.0.1');
  });

  it.each(['prod', 'uat', ''])('listens everywhere when LAB_ENV is %j', (LAB_ENV) => {
    expect(listenHost({ LAB_ENV })).toBe('0.0.0.0');
  });
});
