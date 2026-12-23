import { formatPaise } from '@cleartrail/core';
import MuiLink from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { istDate } from '../api/alerts';
import { api } from '../api/client';
import { ringNames, ringStrength, type RingItem, type RingSnapshot } from '../api/rings';
import { useUser } from '../auth/AuthProvider';
import { Facts } from './Page';

/** Lets an investigator choose one of the rings a customer belongs to. */
export function RingSelect({
  customerId,
  value,
  disabled,
  onChange,
}: {
  customerId: string;
  value: string;
  disabled: boolean;
  onChange(ringId: string): void;
}) {
  const user = useUser();
  const query = `customerId=${customerId}&pageSize=100`;
  const rings = useQuery({
    queryKey: ['rings', user.id, query],
    queryFn: () => api<{ items: RingItem[] }>(`/rings?${query}`),
  });
  const items = rings.data?.items ?? [];
  return (
    <TextField
      select
      label="Fraud ring"
      disabled={disabled || !items.length}
      value={items.some(({ id }) => id === value) ? value : ''}
      onChange={(event) => onChange(event.target.value)}
      error={rings.isError}
      helperText={
        rings.isPending
          ? 'Loading rings…'
          : rings.isError
            ? rings.error.message
            : items.length
              ? undefined
              : 'This customer is not in any ring.'
      }
    >
      {items.map(({ id, members, strength }) => (
        <MenuItem key={id} value={id} sx={{ whiteSpace: 'normal' }}>
          {ringNames(members)} ({ringStrength(strength).label.toLowerCase()})
        </MenuItem>
      ))}
    </TextField>
  );
}

/** The parts of a pinned ring worth reading at a glance, as they were when it was pinned. */
export function PinnedRing({ snapshot: { ring, members } }: { snapshot: RingSnapshot }) {
  const unseen = members.filter(({ hasAlert }) => !hasAlert);
  return (
    <>
      <Facts
        items={[
          ['Customers', ringNames(members)],
          ['Without an alert', unseen.length ? ringNames(unseen) : 'None'],
          ['Strength', ringStrength(ring.strength).label],
          ['Money moved', formatPaise(ring.movedPaise)],
          ['Last payment', `${istDate.format(new Date(ring.endedAt))} IST`],
        ]}
      />
      <MuiLink component={Link} to={`/rings?ringId=${ring.id}`} variant="body2">
        Open this ring
      </MuiLink>
    </>
  );
}
