import { describe, expect, it } from 'vitest';
import React from 'react';
import { render, cleanup, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { WidgetLandingPageRoute, widgetLandingPages } from './widgetLandingPages';

const CONFIGS = Object.entries(widgetLandingPages).map(([key, config]) => ({ key, config }));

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
  it('assigns a unique slug to every configured page', () => {
    expect(new Set(CONFIGS.map((entry) => entry.config.slug)).size).toBe(CONFIGS.length);
  });

  it('renders nothing for an unknown slug', () => {
    const { container } = renderSlug('does-not-exist');
    expect(container.innerHTML).toBe('');
    cleanup();
  });

  describe.each(CONFIGS)('$key', ({ config }) => {
    it('publishes its own canonical URL and page title', async () => {
      renderSlug(config.slug);

      const canonicalUrl = `https://widgets.tk.sg/widgets/${config.slug}`;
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
