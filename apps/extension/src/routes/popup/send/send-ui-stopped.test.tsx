import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Stopped } from './send-ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Stopped', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const render = (props: Partial<Parameters<typeof Stopped>[0]> = {}) => {
    const onRetry = vi.fn();
    act(() =>
      root.render(
        <MemoryRouter>
          <Stopped sending='sending 1 zec' onCancel={() => {}} onRetry={onRetry} {...props} />
        </MemoryRouter>,
      ),
    );
    const button = (label: string) =>
      [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
    return { onRetry, button };
  };

  it('without sync, shows the error and an enabled try again, as before', () => {
    const { onRetry, button } = render({ error: 'insufficient funds' });
    expect(host.textContent).toContain('insufficient funds');
    const retry = button('try again')!;
    expect(retry.disabled).toBe(false);
    act(() => retry.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('while catching up, shows live progress and holds try again', () => {
    const { button } = render({
      sync: { current: 3_150_000, tip: 3_200_000, percent: 98, caughtUp: false },
    });
    expect(host.textContent).toContain(
      'zafu is still catching up with the chain · nothing was sent',
    );
    expect(host.textContent).toContain('3,150,000 of 3,200,000 · 98%');
    expect(host.querySelector('[style*="width: 98%"]')).not.toBeNull();
    expect(button('try again')).toBeUndefined();
    expect(button('catching up')!.disabled).toBe(true);
  });

  it('while catching up with no tip yet, shows no heights and holds try again', () => {
    const { button } = render({ sync: { current: 10, tip: 0, percent: 0, caughtUp: false } });
    expect(host.textContent).not.toContain(' of ');
    expect(button('catching up')!.disabled).toBe(true);
  });

  it('once caught up, offers try again and waits for the tap', () => {
    const { onRetry, button } = render({
      sync: { current: 3_200_000, tip: 3_200_000, percent: 100, caughtUp: true },
    });
    expect(host.textContent).toContain('zafu has caught up · you can try again');
    expect(onRetry).not.toHaveBeenCalled();
    const retry = button('try again')!;
    expect(retry.disabled).toBe(false);
    act(() => retry.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
