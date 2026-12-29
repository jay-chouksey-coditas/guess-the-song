import { describe, expect, it } from 'vitest';
import { recallRoom, rememberRoom } from './invite';

function memory() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

describe('the room of an invite link, kept across sign-in', () => {
  it('comes back once', () => {
    const storage = memory();
    rememberRoom('ABC234', () => storage);
    expect(recallRoom(() => storage)).toBe('ABC234');
    expect(recallRoom(() => storage)).toBe('');
  });

  it('is not forgotten by a second sign-in click from a page without a code', () => {
    const storage = memory();
    rememberRoom('ABC234', () => storage);
    rememberRoom('', () => storage);
    expect(recallRoom(() => storage)).toBe('ABC234');
  });

  it('is only ever a room code', () => {
    const storage = memory();
    storage.setItem('room', '//evil.example');
    expect(recallRoom(() => storage)).toBe('');
  });

  it('is given up on quietly where storage is refused', () => {
    const refuse = () => {
      throw new Error('SecurityError');
    };
    const broken = { getItem: refuse, setItem: refuse, removeItem: refuse };
    for (const storage of [refuse, () => broken]) {
      expect(() => rememberRoom('ABC234', storage)).not.toThrow();
      expect(recallRoom(storage)).toBe('');
    }
    // By default it is sessionStorage, which this runtime does not have.
    expect(() => rememberRoom('ABC234')).not.toThrow();
    expect(recallRoom()).toBe('');
  });
});
