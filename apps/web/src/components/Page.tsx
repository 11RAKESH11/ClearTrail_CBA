import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';
import { UiIcon } from './UiIcon';

export function PageHeader({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      flexWrap="wrap"
      justifyContent="space-between"
      alignItems={{ sm: 'center' }}
      gap={2}
    >
      <Box sx={{ minWidth: 0, flex: { sm: '1 1 260px' } }}>
        <Typography variant="h1">{title}</Typography>
        {description && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {description}
          </Typography>
        )}
      </Box>
      {children && (
        <Stack direction="row" flexWrap="wrap" gap={1} sx={{ flexShrink: 0 }}>
          {children}
        </Stack>
      )}
    </Stack>
  );
}

/** The light grey frame around a white card. */
export const frame = {
  minWidth: 0,
  p: 1,
  bgcolor: '#f7f8fa',
  borderColor: '#eff1f4',
  boxShadow: 'none',
};

/** The white card in a frame. */
export const framed = { minWidth: 0, overflow: 'hidden', borderRadius: '12px' };

/**
 * A titled card in a frame. Set `flush` when the content is a table or list that reaches the edges.
 */
export function Section({
  title,
  description,
  action,
  flush = false,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <Paper sx={{ ...frame, pt: 0.5, display: 'flex', flexDirection: 'column' }}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        gap={2}
        sx={{ px: { xs: 1, sm: 1.5 }, minHeight: 52, py: description ? 1.25 : 0.75 }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h2">{title}</Typography>
          {description && (
            <Typography variant="body2" color="text.secondary">
              {description}
            </Typography>
          )}
        </Box>
        {action}
      </Stack>
      <Paper sx={{ ...framed, flex: 1, p: flush ? 0 : { xs: 2, sm: 2.5 } }}>{children}</Paper>
    </Paper>
  );
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <Stack alignItems="center" gap={1.5} sx={{ px: 2, py: 5, textAlign: 'center' }}>
      <Typography color="text.secondary">{children}</Typography>
      {action}
    </Stack>
  );
}

/** Says what could not be loaded, with a button to try again. */
export function Failed({ children, retry }: { children: ReactNode; retry(): void }) {
  return (
    <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>
      {children}
    </Alert>
  );
}

export type Tone = 'neutral' | 'info' | 'accent' | 'success' | 'warning' | 'danger';
const tones: Record<Tone, { bgcolor: string; color: string }> = {
  neutral: { bgcolor: '#f2f4f7', color: '#000000' },
  info: { bgcolor: '#e6f3fb', color: '#175c87' },
  accent: { bgcolor: 'primary.light', color: 'primary.dark' },
  success: { bgcolor: '#e4f6ee', color: '#05603f' },
  warning: { bgcolor: '#fef7dc', color: '#7a4d05' },
  danger: { bgcolor: '#fdecea', color: '#a61b12' },
};

export function StatusChip({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  return (
    <Chip
      size="small"
      label={label}
      sx={{
        ...tones[tone],
        height: 'auto',
        minHeight: 24,
        maxWidth: '100%',
        '& .MuiChip-label': { whiteSpace: 'normal', py: 0.25 },
      }}
    />
  );
}

/** The purple field that stands out at the top of a start page. */
export const highlight = {
  p: { xs: 2, sm: 2.5 },
  bgcolor: 'primary.light',
  borderColor: '#e4dcfd',
  boxShadow: 'none',
};

/** What comes first for this person: something to do, or that nothing is waiting. */
export function StartHere({
  icon,
  title,
  children,
  tone = 'accent',
  to,
  action,
}: {
  icon: ComponentProps<typeof UiIcon>['name'];
  title: ReactNode;
  children: ReactNode;
  tone?: Tone;
  to?: string;
  action?: string;
}) {
  const { bgcolor, color } = tones[tone];
  return (
    <Paper
      sx={{
        ...highlight,
        ...(tone !== 'accent' && { bgcolor, borderColor: 'transparent' }),
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: { xs: 'flex-start', sm: 'center' },
        gap: 2,
      }}
    >
      <Box
        aria-hidden
        sx={{
          display: 'grid',
          placeItems: 'center',
          width: 44,
          height: 44,
          flexShrink: 0,
          borderRadius: '12px',
          bgcolor: '#fff',
          color: tone === 'accent' ? 'primary.main' : color,
        }}
      >
        <UiIcon name={icon} sx={{ fontSize: 23 }} />
      </Box>
      <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
        <Typography variant="h2" sx={{ textWrap: 'balance' }}>
          {title}
        </Typography>
        <Typography variant="body2" component="div" sx={{ mt: 0.25, textWrap: 'pretty' }}>
          {children}
        </Typography>
      </Box>
      {to && (
        <Button
          component={Link}
          to={to}
          variant="contained"
          sx={{ flex: { xs: '1 1 100%', sm: 'none' } }}
        >
          {action}
        </Button>
      )}
    </Paper>
  );
}

export function StartHereLoading() {
  return (
    <Box role="status" aria-label="Loading what comes first">
      <Skeleton variant="rounded" height={86} sx={{ borderRadius: '16px' }} />
    </Box>
  );
}

export function Facts({ items }: { items: (readonly [string, ReactNode])[] }) {
  return (
    <Box component="dl" sx={{ m: 0 }}>
      {items.map(([label, value]) => (
        <Stack
          key={label}
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          gap={2}
          sx={{ py: 0.75 }}
        >
          <Typography component="dt" variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography
            component="dd"
            variant="body2"
            sx={{ m: 0, textAlign: 'right', overflowWrap: 'anywhere' }}
          >
            {value}
          </Typography>
        </Stack>
      ))}
    </Box>
  );
}

/** Shows the start of a long identifier; the full value stays available on hover. */
export function Reference({ id }: { id: string }) {
  return (
    <Box
      component="span"
      title={id}
      sx={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '0.8125rem' }}
    >
      {id.length > 12 ? id.slice(0, 8) : id}
    </Box>
  );
}

export function StatusTabs({
  label,
  value,
  options,
  onChange,
  inCard = true,
}: {
  label: string;
  value: string;
  options: readonly (readonly [value: string, label: string])[];
  onChange(value: string): void;
  /** Tabs at the top of a card keep a distance to its edge. */
  inCard?: boolean;
}) {
  return (
    <Tabs
      value={value}
      onChange={(_event, next: string) => onChange(next)}
      variant="scrollable"
      scrollButtons="auto"
      allowScrollButtonsMobile
      aria-label={label}
      sx={{ px: inCard ? { xs: 0.5, sm: 1 } : 0, borderBottom: 1, borderColor: 'divider' }}
    >
      {options.map(([option, text]) => (
        <Tab key={option} value={option} label={text} />
      ))}
    </Tabs>
  );
}

/** Lays out main content beside a narrower column on wide screens. */
export function TwoColumns({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2.5,
        alignItems: 'start',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 340px' },
      }}
    >
      <Stack spacing={2.5} sx={{ minWidth: 0 }}>
        {main}
      </Stack>
      <Stack spacing={2.5} sx={{ minWidth: 0 }}>
        {aside}
      </Stack>
    </Box>
  );
}
