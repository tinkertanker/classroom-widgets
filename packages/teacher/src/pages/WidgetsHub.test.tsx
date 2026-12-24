import React from 'react';
import { render } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import WidgetsHub from './WidgetsHub';
import { widgetLandingPages } from './widgets/widgetLandingPages';

it('links to every widget landing page', () => {
  const { container } = render(
    <HelmetProvider>
      <MemoryRouter>
        <WidgetsHub />
      </MemoryRouter>
    </HelmetProvider>
  );
  const hrefs = Array.from(container.querySelectorAll('a'), a => a.getAttribute('href'));

  for (const slug of Object.keys(widgetLandingPages)) {
    expect(hrefs).toContain(`/widgets/${slug}`);
  }
});
