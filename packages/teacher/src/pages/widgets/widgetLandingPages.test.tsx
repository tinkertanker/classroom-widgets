import { describe, expect, it } from 'vitest';
import React from 'react';
import { render, cleanup, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { WidgetLandingPageRoute, widgetLandingPages } from './widgetLandingPages';

const CONFIGS = Object.entries(widgetLandingPages).map(([slug, config]) => ({ slug, config }));

const renderSlug = (slug: string) =>
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[`/widgets/${slug}`]}>
        <Routes>
          <Route path="/widgets/:slug" element={<WidgetLandingPageRoute />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  );

describe('widget landing pages', () => {
  it('renders nothing for an unknown slug', () => {
    const { container } = renderSlug('does-not-exist');
    expect(container.innerHTML).toBe('');
    cleanup();
  });

  it('renders nothing for inherited Object prototype keys', () => {
    const { container } = renderSlug('toString');
    expect(container.innerHTML).toBe('');
    cleanup();
  });

  it('matches slugs case-insensitively with a lowercase canonical URL', async () => {
    renderSlug('Timer');

    const canonicalUrl = 'https://widgets.tk.sg/widgets/timer';
    await waitFor(() => expect(document.title).toBe(widgetLandingPages.timer.meta.title));
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonicalUrl);
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(canonicalUrl);

    cleanup();
  });

  describe.each(CONFIGS)('$slug', ({ slug, config }) => {
    it('publishes its own canonical URL and page title', async () => {
      renderSlug(slug);

      const canonicalUrl = `https://widgets.tk.sg/widgets/${slug}`;
      // react-helmet-async applies its head mutations on the next animation frame.
      await waitFor(() => expect(document.title).toBe(config.meta.title));
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonicalUrl);
      expect(document.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(canonicalUrl);
      expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(config.meta.description);
      expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(config.meta.ogTitle);
      expect(document.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(config.meta.ogDescription);

      cleanup();
    });
  });
});
