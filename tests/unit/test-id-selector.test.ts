import { describe, it, expect } from 'vitest';
import { testIdSelector } from '../../src/lib/visibility-engine';

describe('testIdSelector', () => {
  const evil = 'x"]{}*{display:none}[a="';
  const ids = ['tab"q', 'a\\b', evil, 'normal-id.1'];

  it('is accepted by querySelector and matches only the raw id', () => {
    document.body.innerHTML = '';
    for (const id of ids) {
      const el = document.createElement('div');
      el.setAttribute('data-testid', id);
      document.body.appendChild(el);
    }
    const other = document.createElement('div');
    other.setAttribute('data-testid', 'x');
    document.body.appendChild(other);

    for (const id of ids) {
      const sel = testIdSelector(id);
      const hits = document.querySelectorAll(sel);
      expect(hits.length).toBe(1);
      expect(hits[0].getAttribute('data-testid')).toBe(id);
    }
  });

  it('plain id keeps the simple attribute form', () => {
    expect(testIdSelector('abc')).toBe('[data-testid="abc"]');
  });
});
