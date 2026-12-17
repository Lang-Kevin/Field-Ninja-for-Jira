import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/lib/visibility-engine', () => ({ toggleField: vi.fn() }));
vi.mock('../../src/lib/storage-service', () => ({ toggleField: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/lib/dom-observer', () => ({ markOwnMutation: (fn: () => void) => fn() }));

import { mountFieldToggle } from '../../src/lib/ui-overlay';

describe('mountFieldToggle a11y', () => {
  it('is a focusable native button whose aria-label flips; click commits', () => {
    const containerNode = document.createElement('div');
    document.body.appendChild(containerNode);
    const field = { id: 'f1', label: 'Labels', containerNode, protected: false } as any;
    const onCommit = vi.fn();
    mountFieldToggle('h', field, 'P', '1', false, onCommit);

    const btn = containerNode.querySelector('.jfv-field-toggle') as HTMLButtonElement;
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.type).toBe('button');
    expect(btn.getAttribute('tabindex')).toBeNull(); // native default order, not removed from tab flow
    const before = btn.getAttribute('aria-label');

    btn.focus();
    expect(document.activeElement).toBe(btn);
    btn.click(); // native button: Enter/Space dispatch click
    expect(onCommit).toHaveBeenCalledWith('f1', true);
    expect(btn.getAttribute('aria-label')).not.toBe(before);
  });
});

describe('mountFieldToggle compact', () => {
  it('adds badge class only when compact', () => {
    for (const compact of [true, false]) {
      const containerNode = document.createElement('div');
      document.body.appendChild(containerNode);
      mountFieldToggle('h', { id: 'x', label: 'X', containerNode, compact } as any, 'P', '1', false);
      expect(containerNode.querySelector('.jfv-field-toggle')!.classList.contains('jfv-field-toggle--badge')).toBe(compact);
    }
  });
});

describe('mountFieldToggle click isolation', () => {
  it('does not let the click reach Jira handlers on the container or its parent', () => {
    const parent = document.createElement('div');
    const containerNode = document.createElement('div');
    parent.appendChild(containerNode);
    document.body.appendChild(parent);
    const inner = vi.fn();
    const outer = vi.fn();
    containerNode.addEventListener('click', inner);
    parent.addEventListener('click', outer);
    const onCommit = vi.fn();
    mountFieldToggle('h', { id: 'f1', label: 'L', containerNode, protected: false } as any, 'P', '1', false, onCommit);
    const btn = containerNode.querySelector('.jfv-field-toggle') as HTMLButtonElement;
    const before = btn.getAttribute('aria-label');
    btn.click();
    expect(inner).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
    expect(onCommit).toHaveBeenCalledWith('f1', true);
    expect(btn.getAttribute('aria-label')).not.toBe(before);
  });
});
