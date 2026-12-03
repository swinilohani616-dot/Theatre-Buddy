import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { READY, UNAVAILABLE, renderRoute, stubReadiness } from '../../test/render';

describe('StatusPage', () => {
  it('shows a loading state, then healthy checks', async () => {
    stubReadiness(READY);
    renderRoute('/status');
    expect(screen.getByLabelText('Checking service status')).toBeTruthy();
    expect(await screen.findByText('All systems are working')).toBeTruthy();
    expect(screen.getByText('Database')).toBeTruthy();
    expect(screen.getByText('Up (4 ms)')).toBeTruthy();
    expect(screen.getByText(/Last checked at/)).toBeTruthy();
  });

  it('explains a degraded service when readiness returns 503', async () => {
    stubReadiness(UNAVAILABLE);
    renderRoute('/status');
    expect(await screen.findByText('Theatre Buddy is having problems')).toBeTruthy();
    expect(screen.getByText('Down: connection failed')).toBeTruthy();
  });

  it('tells the user what to do when the API cannot be reached, and retries on request', async () => {
    const fetchMock = stubReadiness(null);
    renderRoute('/status');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Can't reach the Theatre Buddy API");
    expect(alert.textContent).toContain('start it with pnpm dev');

    const callsBefore = fetchMock.mock.calls.length;
    stubReadiness(READY);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('All systems are working')).toBeTruthy();
    expect(callsBefore).toBeGreaterThan(0);
  });
});
