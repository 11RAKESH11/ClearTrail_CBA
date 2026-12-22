import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { istDate, type AlertDetail } from '../api/alerts';
import { explainAlert } from '../explainAlert';

/** Plain-words reasons for an alert, shown above the detailed rule evidence. */
export function AlertSummary({ detail }: { detail: Pick<AlertDetail, 'evaluations' | 'results'> }) {
  const reasons = explainAlert(detail);
  if (!reasons.length) return null;
  return (
    <Paper sx={{ p: 2.5 }}>
      <Typography variant="h3">In plain words</Typography>
      <Box component="ul" aria-label="Reasons in plain words" sx={{ m: 0, mt: 1.5, p: 0 }}>
        {reasons.map(({ code, name, text, matches, postedAt }) => (
          <Box
            component="li"
            key={code}
            sx={{
              listStyle: 'none',
              py: 1.5,
              borderTop: 1,
              borderColor: 'divider',
            }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {name}
            </Typography>
            <Typography sx={{ mt: 0.25, maxWidth: '68ch' }}>{text}</Typography>
            {matches > 1 && (
              <Typography variant="caption" component="p" sx={{ m: 0, mt: 0.5 }}>
                Matched on {matches} transactions. These figures are from the latest,{' '}
                {istDate.format(new Date(postedAt))} IST.
              </Typography>
            )}
          </Box>
        ))}
      </Box>
      <Typography variant="body2" sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
        An alert is a reason to look closer, not proof of wrongdoing.
      </Typography>
    </Paper>
  );
}
