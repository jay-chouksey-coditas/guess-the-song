import { describe, expect, it } from 'vitest';
import { withAs } from './api';

describe('withAs', () => {
  it("passes the page's ?as= on to the server", () => {
    expect(withAs('/api/me', '?as=a%40coditas.com')).toBe('/api/me?as=a%40coditas.com');
    expect(withAs('/api/ws?code=ABC', '?as=a@coditas.com')).toBe(
      '/api/ws?code=ABC&as=a%40coditas.com',
    );
  });

  it('leaves the path alone without one', () => {
    expect(withAs('/api/me', '')).toBe('/api/me');
    expect(withAs('/api/me', '?x=1')).toBe('/api/me');
  });
});
