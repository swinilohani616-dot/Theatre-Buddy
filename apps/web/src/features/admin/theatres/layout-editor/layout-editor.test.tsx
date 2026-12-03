import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdminHallDetail, LayoutVersion } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../../../auth/session';
import { USER } from '../../../../test/fixtures';
import { mockApi, problem, renderRoute, type MockRequest } from '../../../../test/render';
import { starterSpec } from './spec-builder';

const VENUE = '0190f0a0-0000-7000-8000-0000000000a1';
const HALL = '0190f0a0-0000-7000-8000-0000000000b1';
const ACTIVE = '0190f0a0-0000-7000-8000-0000000000c1';
const PATH = `/admin/theatres/${VENUE}/halls/${HALL}/layout`;

const hall = (overrides: Partial<AdminHallDetail> = {}): AdminHallDetail => ({
  id: HALL,
  name: 'Audi 1',
  formats: ['2D'],
  status: 'ACTIVE',
  activeLayout: null,
  draftCount: 0,
  venue: { id: VENUE, name: 'PVR Nexus', currency: 'INR' },
  seatCategories: [
    { id: 'cat-classic', code: 'CLASSIC', name: 'Classic', colorHex: '#B9B0C4', sortOrder: 0 },
    { id: 'cat-prime', code: 'PRIME', name: 'Prime', colorHex: '#B4485F', sortOrder: 1 },
  ],
  canManage: true,
  ...overrides,
});

const version = (v: number, status: LayoutVersion['status'], active = false): LayoutVersion => ({
  id: v === 1 ? ACTIVE : `0190f0a0-0000-7000-8000-00000000000${v}`,
  version: v,
  status,
  seatCount: 144,
  createdAt: '2026-12-01T10:00:00Z',
  publishedAt: status === 'DRAFT' ? null : '2026-12-01T10:05:00Z',
  createdBy: 'Admin',
  active,
});

function setup(options: { hall?: AdminHallDetail; routes?: Parameters<typeof mockApi>[0] } = {}) {
  applyAuthResponse({
    user: { ...USER, role: 'PLATFORM_ADMIN' },
    accessToken: 'token',
    expiresIn: 900,
  });
  const requests = mockApi({
    'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID'),
    [`GET /api/v1/admin/halls/${HALL}`]: { body: options.hall ?? hall() },
    [`GET /api/v1/admin/halls/${HALL}/layouts`]: { body: { items: [] } },
    ...options.routes,
  });
  return { requests, ...renderRoute(PATH) };
}

const seatingPanel = () => screen.getByRole('tabpanel', { name: 'Seating' });
const report = () => screen.getByRole('region', { name: /Layout is valid|problems to fix/ });

describe('layout editor', () => {
  it('starts a new hall from a starter layout and previews it in 2D', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Layout of Audi 1' })).toBeTruthy();
    expect(screen.getByText(/Started from a starter layout/)).toBeTruthy();
    await waitFor(() =>
      expect(report().textContent).toContain('144 seats, 144 for sale, 0 wheelchair spaces'),
    );
    // The customer seat map draws the draft.
    expect(screen.getByRole('button', { name: /Row A, seat 1, Classic/ })).toBeTruthy();
  });

  it('generates rows with the row generator', async () => {
    setup();
    const generator = await screen.findByRole('form', { name: 'Row generator for Main' });
    fireEvent.change(within(generator).getByLabelText('Rows'), { target: { value: '3' } });
    fireEvent.change(within(generator).getByLabelText('Seats per block'), {
      target: { value: '2, 6, 2' },
    });
    fireEvent.change(within(generator).getByLabelText('Category'), { target: { value: 'PRIME' } });
    fireEvent.click(within(generator).getByRole('button', { name: 'Generate rows' }));
    await waitFor(() => expect(report().textContent).toContain('30 seats, 30 for sale'));
    expect(within(seatingPanel()).getByText('Rows (3, front to back)')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Row C, seat 10, Prime/ })).toBeTruthy();

    // Bad generator input is explained next to the field and changes nothing.
    fireEvent.change(within(generator).getByLabelText('Seats per block'), {
      target: { value: 'four' },
    });
    fireEvent.click(within(generator).getByRole('button', { name: 'Generate rows' }));
    expect(within(generator).getByText(/Enter seats per block/)).toBeTruthy();
    expect(within(generator).getByLabelText('Seats per block').getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it('adds wheelchair spaces and recliner rows', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Layout of Audi 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Add wheelchair spaces to row A' }));
    await waitFor(() => expect(report().textContent).toContain('4 wheelchair spaces'));
    expect(
      screen.getByRole('button', { name: /Row A, seat 1, Classic.*wheelchair/i }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Recliner row H' }));
    expect(
      screen.getByRole('button', { name: 'Recliner row H' }).getAttribute('aria-pressed'),
    ).toBe('true');
    // Recliners are 0.9 m deep at a 1 m pitch: the geometry check reports the problem.
    await waitFor(() => expect(report().textContent).toMatch(/problems? to fix/));
  });

  it('shows field and geometry errors inline and blocks publishing', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Layout of Audi 1' });
    fireEvent.click(screen.getByRole('tab', { name: 'Hall and screen' }));
    const width = screen.getByLabelText('Width', { selector: '#layout-field-hall-widthM' });
    fireEvent.change(width, { target: { value: '' } });
    await waitFor(() => expect(width.getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText('Enter a number', { selector: 'p' })).toBeTruthy();
    expect(within(report()).getByRole('button', { name: 'Hall › Width' })).toBeTruthy();
    expect(screen.getByText('Fix the problems listed below to see the preview.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Publish…' }).disabled).toBe(true);

    // A hall too narrow for its rows: a geometry issue, pinned to the rows involved.
    fireEvent.change(width, { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Width', { selector: '#layout-field-screen-widthM' }), {
      target: { value: '10' },
    });
    await waitFor(() => expect(report().textContent).toContain('Outside the walls'));
    fireEvent.click(screen.getByRole('tab', { name: 'Seating' }));
    // The report names up to five seats; their rows show the message.
    expect(
      within(seatingPanel()).getAllByText(/seats fall outside the hall walls/).length,
    ).toBeGreaterThan(0);
  });

  it('maps server validation errors onto the fields', async () => {
    setup({
      routes: {
        [`POST /api/v1/admin/halls/${HALL}/layouts/validate`]: problem(400, 'VALIDATION_FAILED', {
          fields: [{ path: 'spec.sections.0.rowPitchM', message: 'Too small for recliners' }],
        }),
      },
    });
    await screen.findByRole('heading', { name: 'Layout of Audi 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Check on the server' }));
    expect(await screen.findByText('Too small for recliners', { selector: 'p' })).toBeTruthy();
    expect(screen.getByLabelText('Row pitch (m)').getAttribute('aria-invalid')).toBe('true');
  });

  it('shows the server geometry report when saving is refused', async () => {
    setup({
      routes: {
        [`POST /api/v1/admin/halls/${HALL}/layouts`]: problem(422, 'LAYOUT_INVALID', {
          detail: 'Unknown seat categories for this theatre: VIP',
          meta: { issues: [{ code: 'UNKNOWN_CATEGORY', message: 'Unknown: VIP', seats: [] }] },
        }),
      },
    });
    await screen.findByRole('heading', { name: 'Layout of Audi 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Unknown: VIP')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Unknown seat categories');
  });

  it('saves a draft and publishes it, then lists the version', async () => {
    let versions: LayoutVersion[] = [];
    const { requests } = setup({
      routes: {
        [`GET /api/v1/admin/halls/${HALL}/layouts`]: () => ({ body: { items: versions } }),
        [`POST /api/v1/admin/halls/${HALL}/layouts`]: () => {
          versions = [version(2, 'DRAFT')];
          return { status: 201, body: { id: versions[0]!.id, version: 2, seatCount: 144 } };
        },
        [`POST /api/v1/admin/layouts/${version(2, 'DRAFT').id}/publish`]: () => {
          versions = [version(2, 'PUBLISHED', true)];
          return { body: { id: versions[0]!.id } };
        },
      },
    });
    await screen.findByRole('heading', { name: 'Layout of Audi 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Publish…' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('144 seats');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish now' }));
    expect(
      await screen.findByText('Version 2 is published. New shows in Audi 1 will use it.'),
    ).toBeTruthy();

    const created = requests.find(
      (r: MockRequest) => r.method === 'POST' && r.path.endsWith(`/halls/${HALL}/layouts`),
    );
    expect(created!.body).toEqual({ spec: starterSpec('CLASSIC') });
    const history = screen.getByRole('region', { name: 'Version history' });
    expect(await within(history).findByText(/Published · active for new shows/)).toBeTruthy();

    // Publishing again does not create another draft of the same spec.
    fireEvent.click(screen.getByRole('button', { name: 'Publish…' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Publish now' }),
    );
    await waitFor(() =>
      expect(
        requests.filter((r) => r.method === 'POST' && r.path.endsWith('/layouts')),
      ).toHaveLength(1),
    );
  });

  it('starts from the published layout and loads other versions', async () => {
    const published = starterSpec('PRIME');
    const draft = {
      ...starterSpec('CLASSIC'),
      sections: [{ ...starterSpec('CLASSIC').sections[0]!, name: 'Stalls' }],
    };
    setup({
      hall: hall({ activeLayout: { id: ACTIVE, version: 1, seatCount: 144 } }),
      routes: {
        [`GET /api/v1/admin/halls/${HALL}/layouts`]: {
          body: { items: [version(2, 'DRAFT'), version(1, 'PUBLISHED', true)] },
        },
        [`GET /api/v1/admin/layouts/${ACTIVE}/spec`]: {
          body: { id: ACTIVE, hallId: HALL, version: 1, status: 'PUBLISHED', spec: published },
        },
        [`GET /api/v1/admin/layouts/${version(2, 'DRAFT').id}/spec`]: {
          body: {
            id: version(2, 'DRAFT').id,
            hallId: HALL,
            version: 2,
            status: 'DRAFT',
            spec: draft,
          },
        },
      },
    });
    expect(await screen.findByText('Started from version 1 (published).')).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Row A, seat 1, Prime/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Load version 2 into the editor' }));
    expect(await screen.findByText(/Loaded version 2/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Stalls' })).toBeTruthy();
  });

  it('is view only for staff who do not manage the theatre', async () => {
    setup({ hall: hall({ canManage: false }) });
    expect(
      await screen.findByText("Only the theatre's managers can save or publish layouts."),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish…' })).toBeNull();
  });

  it('explains a hall without seat categories, and load failures', async () => {
    setup({ hall: hall({ seatCategories: [] }) });
    expect(await screen.findByText('Add seat categories first')).toBeTruthy();
  });

  it('explains a hall the staff member cannot open, without a pointless retry', async () => {
    setup({ routes: { [`GET /api/v1/admin/halls/${HALL}`]: problem(403, 'FORBIDDEN') } });
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
