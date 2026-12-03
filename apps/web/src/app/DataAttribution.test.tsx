import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DataAttribution, OSM_NOTICE, TMDB_NOTICE } from './DataAttribution';

function renderWith(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <DataAttribution />
    </QueryClientProvider>,
  );
}

describe('DataAttribution', () => {
  it('always credits OpenStreetMap, linking to its copyright page', () => {
    renderWith(new QueryClient());
    const link = screen.getByRole('link', { name: OSM_NOTICE });
    expect(link.getAttribute('href')).toBe('https://www.openstreetmap.org/copyright');
    expect(screen.queryByText(TMDB_NOTICE)).toBeNull();
  });

  it('shows the TMDB notice once TMDB posters are loaded', () => {
    const client = new QueryClient();
    client.setQueryData(['events', {}], { items: [{ posterUrl: null }] });
    renderWith(client);
    expect(screen.queryByText(TMDB_NOTICE)).toBeNull();

    act(() => {
      client.setQueryData(['event', 'wildwood-2026'], {
        posterUrl: 'https://image.tmdb.org/t/p/w500/abc.jpg',
      });
    });
    expect(screen.getByRole('link', { name: TMDB_NOTICE })).toBeTruthy();
  });
});
