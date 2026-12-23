import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Testing Library only cleans up automatically when Vitest globals are enabled.
afterEach(cleanup);
// Pages load their code when they first open. On a busy computer that alone can take seconds.
configure({ asyncUtilTimeout: 15_000 });

// jsdom has no matchMedia. Emulate a 1280-pixel-wide desktop screen for min-width queries.
window.matchMedia = (query: string) => {
  const minWidth = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: minWidth ? 1280 >= Number(minWidth[1]) : false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  } as MediaQueryList;
};
