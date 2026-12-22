import { formatPaise } from '@cleartrail/core';
import Box from '@mui/material/Box';
import MuiLink from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { Link } from 'react-router';
import type { UnusualDay } from '../api/alerts';

const paise = (value: number) => formatPaise(Math.round(value));
const count = (value: number) => new Intl.NumberFormat('en-IN').format(Math.round(value));
const percent = (value: number) => `${Math.round(value * 100)}%`;
const times = (value: number) =>
  `${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(value)} times`;
const days = (value: number) => `${count(value)} ${Math.round(value) === 1 ? 'day' : 'days'}`;

/** What each fact is called on screen, and how its values are written. */
const FACTS: Record<string, readonly [label: string, format: (value: number) => string]> = {
  postings: ['Transactions that day', count],
  money_in_paise: ['Money in that day', paise],
  money_out_paise: ['Money out that day', paise],
  cash_in_paise: ['Cash deposited that day', paise],
  largest_paise: ['Largest amount that day', paise],
  senders: ['People who sent money', count],
  receivers: ['People who received money', count],
  new_counterparties: ['First-time contacts', count],
  night_postings: ['Transactions between 10 pm and 6 am', count],
  busiest_ten_minutes: ['Most transactions in 10 minutes', count],
  idle_days: ['Time since the last activity', days],
  share_spent: ['Share of available money spent', percent],
  pass_through_3d: ['Share of 3-day income sent on', percent],
  counterparties_3d: ['Different contacts in 3 days', count],
  money_in_7d_paise: ['Money in over 7 days', paise],
  money_out_7d_paise: ['Money out over 7 days', paise],
  cash_deposits_7d: ['Cash deposits in 7 days', count],
  in_30d_to_declared: ['30-day income against declared', times],
  in_to_usual: ['Money in against the usual day', times],
  out_to_usual: ['Money out against the usual day', times],
};

const dayFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });

/** Rounded down, and never shown as 100, because no day is certain to be the most unusual. */
export function unusualLabel(percentile: number): string {
  return Math.min(99.9, Math.floor(percentile * 10) / 10).toFixed(1);
}

/** The advisory model score. It is kept apart from the rule score because it changes nothing. */
export function UnusualScore({ unusual }: { unusual: UnusualDay | null | undefined }) {
  return (
    <Paper component="section" aria-labelledby="unusual-score" sx={{ p: 2.5 }}>
      <Typography variant="h2" id="unusual-score">
        ML score
      </Typography>
      {unusual ? (
        <>
          <Typography
            sx={{ mt: 1, fontSize: '1.75rem', fontWeight: 600, letterSpacing: '-0.025em' }}
          >
            {unusualLabel(unusual.percentile)}
          </Typography>
          <Typography variant="body2">
            {dayFormat.format(new Date(`${unusual.day}T00:00:00Z`))} was more unusual than{' '}
            {unusualLabel(unusual.percentile)}% of customer days in the simulated training banks.
          </Typography>
          {unusual.reasons.length > 0 && (
            <>
              <Typography variant="body2" component="h3" sx={{ m: 0, mt: 2, fontWeight: 600 }}>
                What raised it most
              </Typography>
              <Box
                component="ul"
                aria-label="What raised the ML score"
                sx={{ m: 0, mt: 0.5, p: 0 }}
              >
                {unusual.reasons.map(({ fact, value, typical }) => {
                  const [label, format] = FACTS[fact] ?? [fact, String];
                  return (
                    <Box
                      component="li"
                      key={fact}
                      sx={{ listStyle: 'none', py: 1, borderTop: 1, borderColor: 'divider' }}
                    >
                      <Typography variant="body2">{label}</Typography>
                      <Typography variant="body2">
                        <strong>{value === null ? 'Not enough history' : format(value)}</strong>,
                        usually {format(typical)}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>
            </>
          )}
        </>
      ) : (
        <Typography variant="body2" sx={{ mt: 1 }}>
          Not available yet. The rules and this alert do not depend on it.
        </Typography>
      )}
      <Typography variant="body2" sx={{ mt: 1, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
        Advice only. It does not change the rule score or this alert. Unusual does not mean
        suspicious.{' '}
        <MuiLink component={Link} to="/model-results">
          How well it works
        </MuiLink>
      </Typography>
    </Paper>
  );
}
