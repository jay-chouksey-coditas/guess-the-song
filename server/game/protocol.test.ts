import { describe, expect, it } from 'vitest';
import { ClientMessage } from './protocol.js';

describe('ClientMessage', () => {
  it.each([
    { type: 'join' },
    { type: 'start', rounds: 5 },
    { type: 'start', rounds: 10 },
    { type: 'start', rounds: 15 },
    { type: 'guess', text: 'Tum Hi Ho' },
    { type: 'next' },
    { type: 'again' },
    { type: 'ping', sent: 1 },
  ])('accepts %o', (message) => {
    expect(ClientMessage.parse(message)).toEqual(message);
  });

  it.each([
    null,
    'join',
    { type: 'leave' },
    { type: 'tick' },
    { type: 'start' },
    { type: 'start', rounds: 7 },
    { type: 'guess' },
    { type: 'guess', text: 'x'.repeat(101) },
    { type: 'ping' },
  ])('refuses %o', (message) => {
    expect(ClientMessage.safeParse(message).success).toBe(false);
  });
});
