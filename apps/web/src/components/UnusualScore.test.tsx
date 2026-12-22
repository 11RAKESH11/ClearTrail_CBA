import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/render';
import { UnusualScore, unusualLabel } from './UnusualScore';

describe('UnusualScore', () => {
  it('shows the score, the day and the reasons in plain words', async () => {
    renderApp(
      <UnusualScore
        unusual={{
          day: '2026-12-20',
          percentile: 99.84,
          modelVersion: 'isolation-forest-1',
          scoredAt: '2026-12-20T10:00:00Z',
          reasons: [
            { fact: 'money_in_paise', value: 55_000_000, typical: 0, effect: 0.1 },
            { fact: 'pass_through_3d', value: 0.98, typical: 0, effect: 0.05 },
            { fact: 'in_30d_to_declared', value: 9.52, typical: 0.9495, effect: 0.02 },
          ],
        }}
      />,
    );
    expect(await screen.findByText('99.8')).toBeInTheDocument();
    expect(screen.getByText(/20 Dec 2026 was more unusual than 99\.8%/)).toBeInTheDocument();
    const reasons = within(screen.getByRole('list', { name: 'What raised the ML score' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(reasons).toEqual([
      'Money in that day₹5,50,000.00, usually ₹0.00',
      'Share of 3-day income sent on98%, usually 0%',
      '30-day income against declared9.5 times, usually 0.9 times',
    ]);
    expect(screen.getByText(/Advice only/)).toBeInTheDocument();
  });

  it('says so when there is no score yet', async () => {
    renderApp(<UnusualScore unusual={null} />);
    expect(await screen.findByText(/Not available yet/)).toBeInTheDocument();
  });

  it('never claims complete certainty', () => {
    expect([0, 42.19, 99.99, 100].map(unusualLabel)).toEqual(['0.0', '42.1', '99.9', '99.9']);
  });
});
