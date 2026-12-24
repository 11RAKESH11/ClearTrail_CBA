import type { StaffRole } from '@cleartrail/core';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { Link as RouterLink, useLocation } from 'react-router';
import { useUser } from '../auth/AuthProvider';
import { PageHeader } from '../components/Page';
import { CustomerHome } from './CustomerHome';
import { StaffHome } from './StaffHome';

const roleSummaries: Record<StaffRole, string> = {
  TELLER: 'Serve customers at the counter.',
  INVESTIGATOR: 'Your alerts and cases at a glance.',
  SUPERVISOR: 'Decisions, alerts and cases that need attention.',
  ADMIN: 'Rules, staff access and system status.',
};

const today = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: 'Asia/Kolkata' });
const hourOfDay = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Kolkata',
});

function greeting(now: Date) {
  const hour = Number(hourOfDay.format(now));
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function HomePage() {
  const user = useUser();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;
  const now = new Date();

  return (
    <Stack spacing={{ xs: 2.5, md: 3 }}>
      {notice && <Alert severity="success">{notice}</Alert>}
      <PageHeader
        title={`${greeting(now)}, ${user.fullName.split(' ')[0]}`}
        description={user.role === 'CUSTOMER' ? today.format(now) : roleSummaries[user.role]}
      >
        {user.role === 'CUSTOMER' && (
          <>
            <Button component={RouterLink} to="/history" variant="outlined">
              Statements
            </Button>
            <Button component={RouterLink} to="/transfer" variant="contained">
              Make a transfer
            </Button>
          </>
        )}
      </PageHeader>
      {user.role === 'CUSTOMER' ? <CustomerHome /> : <StaffHome role={user.role} />}
    </Stack>
  );
}
