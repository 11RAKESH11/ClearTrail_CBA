import { formatPaise } from '@cleartrail/core';
import {
  Box,
  Divider,
  List,
  ListItem,
  ListItemButton,
  Paper,
  Skeleton,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client';
import { useUser } from '../auth/AuthProvider';
import { CustomerSearch } from '../components/CustomerSearch';
import { MoneyMovement } from '../components/MoneyMovement';
import { EmptyState, Facts, Failed, highlight, Section, TwoColumns } from '../components/Page';
import { digits } from '../theme';
import { TransactionDetail } from './HistoryPage';

interface Counter {
  today: { inPaise: number; outPaise: number; entries: number };
  latest: {
    id: string;
    type: 'DEPOSIT' | 'WITHDRAWAL';
    amountPaise: number;
    postedAt: string;
    customerName: string;
    accountNumber: string;
  }[];
}

/** What the teller took in and paid out today, to compare with the cash in the drawer. */
function CashToday({ today: { inPaise, outPaise, entries } }: { today: Counter['today'] }) {
  if (!entries) return <Typography>No cash today yet.</Typography>;
  const difference = inPaise - outPaise;
  return (
    <>
      <Typography
        component="p"
        sx={{
          ...digits,
          fontSize: '1.625rem',
          fontWeight: 600,
          letterSpacing: '-0.03em',
          lineHeight: 1.2,
          overflowWrap: 'anywhere',
        }}
      >
        {formatPaise(Math.abs(difference))}
      </Typography>
      <Typography variant="body2">
        {difference === 0
          ? 'no change in the drawer since this morning'
          : `${difference < 0 ? 'less' : 'more'} in the drawer than this morning`}
      </Typography>
      <Divider sx={{ my: 1.5 }} />
      <Facts
        items={[
          ['Cash in', formatPaise(inPaise)],
          ['Cash out', formatPaise(outPaise)],
          ['Entries', entries],
        ]}
      />
    </>
  );
}

/** The counter: who is next, the latest entries, and the cash of today. */
export function TellerHome() {
  const { id } = useUser();
  const navigate = useNavigate();
  const [openId, setOpenId] = useState<string | null>(null);
  const counter = useQuery({
    queryKey: ['home', id, 'counter'],
    queryFn: () => api<Counter>('/cash-transactions'),
  });
  const latest = counter.data?.latest;
  return (
    <>
      <Paper sx={highlight}>
        <Typography variant="h2" sx={{ mb: 1.5 }}>
          Who is next?
        </Typography>
        <CustomerSearch onSelect={(customer) => navigate(`/customers?customerId=${customer.id}`)} />
      </Paper>
      {counter.isError && (
        <Failed retry={() => void counter.refetch()}>
          Could not load your cash entries. {counter.error.message}
        </Failed>
      )}
      {!counter.isError && (
        <TwoColumns
          main={
            <Section flush title="My latest entries">
              {counter.isPending && (
                <Box role="status" aria-label="Loading my latest entries" sx={{ p: 2 }}>
                  <Skeleton variant="rounded" height={220} />
                </Box>
              )}
              {latest?.length === 0 && (
                <EmptyState>The cash you take in or pay out will show here.</EmptyState>
              )}
              {!!latest?.length && (
                <List disablePadding aria-label="My latest entries">
                  {latest.map((entry, index) => {
                    const comesIn = entry.type === 'DEPOSIT';
                    return (
                      <ListItem key={entry.id} disablePadding divider={index < latest.length - 1}>
                        <ListItemButton
                          onClick={() => setOpenId(entry.id)}
                          sx={{ borderRadius: 0, gap: 1.5, px: { xs: 2, sm: 2.5 }, py: 1.4 }}
                        >
                          <MoneyMovement
                            comesIn={comesIn}
                            title={entry.customerName}
                            kind={comesIn ? 'Deposit' : 'Withdrawal'}
                            postedAt={entry.postedAt}
                            amountPaise={entry.amountPaise}
                          />
                        </ListItemButton>
                      </ListItem>
                    );
                  })}
                </List>
              )}
            </Section>
          }
          aside={
            <Section title="My cash today">
              {counter.data ? (
                <CashToday today={counter.data.today} />
              ) : (
                <Skeleton variant="rounded" height={170} />
              )}
            </Section>
          }
        />
      )}
      {openId && <TransactionDetail id={openId} userId={id} close={() => setOpenId(null)} />}
    </>
  );
}
