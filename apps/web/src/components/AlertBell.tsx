import { hasPermission } from '@cleartrail/core';
import {
  Alert,
  Badge,
  Box,
  Button,
  Fade,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  Paper,
  Popover,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { alertReasons } from '../api/alerts';
import { useAlertUpdates, useMarkAlertsSeen, type AlertUpdate } from '../api/alertUpdates';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel } from './AlertDetailPanel';
import { UiIcon } from './UiIcon';

const STALE_AFTER_MS = 10_000;
const NAMES_IN_MESSAGE = 3;
const visuallyHidden = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
} as const;

const news = ({ isNew }: AlertUpdate) => (isNew ? 'New alert' : 'New activity');
const alertLink = ({ id }: AlertUpdate) => `/alerts?alertId=${id}`;

const relativeTime = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });
function timeAgo(date: string): string {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return relativeTime.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? relativeTime.format(-hours, 'hour')
    : relativeTime.format(-Math.floor(hours / 24), 'day');
}

/** Marks an alert this person has not looked at yet. */
export function UnseenDot() {
  return (
    <Box
      component="span"
      title="Not seen yet"
      sx={{
        display: 'inline-block',
        position: 'relative',
        width: 8,
        height: 8,
        flexShrink: 0,
        borderRadius: '50%',
        bgcolor: 'primary.main',
      }}
    >
      <Box component="span" sx={visuallyHidden}>
        Not seen yet
      </Box>
    </Box>
  );
}

/** The bell in the header. It hears about new alerts and tells the pages to catch up. */
export function AlertBell() {
  const user = useUser();
  const client = useQueryClient();
  const [params] = useSearchParams();
  const { data, isError, dataUpdatedAt, errorUpdatedAt } = useAlertUpdates();
  const markSeen = useMarkAlertsSeen();
  const bell = useRef<HTMLButtonElement>(null);
  const newest = useRef<number | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [arrived, setArrived] = useState<AlertUpdate[]>([]);

  const openAlertId = params.get('alertId');
  useEffect(() => {
    if (!data) return;
    // On the first answer everything is old: it was there before the page opened.
    const before = newest.current ?? Infinity;
    newest.current = Math.max(newest.current ?? 0, data.items[0]?.position ?? 0);
    const arrivals = data.items.filter((item) => item.position > before);
    const earlier = (item: AlertUpdate) => !arrivals.some(({ id }) => id === item.id);
    // The alert on the screen needs no message, because its page says that it has changed.
    setArrived((current) =>
      [...arrivals, ...current.filter(earlier)].filter(
        (item) => item.unseen && item.id !== openAlertId,
      ),
    );
    if (!arrivals.length) return;
    void client.invalidateQueries({ queryKey: ['alerts', user.id] });
    void client.invalidateQueries({ queryKey: ['home', user.id] });
  }, [client, data, openAlertId, user.id]);

  // One missed check is normal. After several, the bell must not look up to date.
  const stale = isError && errorUpdatedAt - dataUpdatedAt > STALE_AFTER_MS;
  const items = data?.items ?? [];
  const unseen = data?.unseen ?? 0;
  const single = arrived.length === 1 ? arrived[0] : undefined;
  const others = arrived.length - NAMES_IN_MESSAGE;
  const names = arrived
    .slice(0, NAMES_IN_MESSAGE)
    .map(({ customerName }) => customerName)
    .join(', ');

  function openList() {
    setArrived([]);
    setListOpen(true);
  }

  function closeList() {
    setArrived([]);
    setListOpen(false);
    if (unseen && items[0]) markSeen.mutate(items[0].position);
  }

  return (
    <>
      <IconButton
        ref={bell}
        aria-label={
          stale
            ? 'Latest alerts, not up to date'
            : unseen
              ? `Latest alerts, ${unseen} new`
              : 'Latest alerts'
        }
        aria-haspopup="dialog"
        aria-expanded={listOpen}
        onClick={openList}
        sx={{
          width: 42,
          height: 42,
          color: 'text.primary',
          bgcolor: '#f3f4f7',
          '&:hover': { bgcolor: '#e8eaee' },
        }}
      >
        <Badge badgeContent={stale ? '!' : unseen} color={stale ? 'warning' : 'error'} max={99}>
          <UiIcon name="bell" sx={{ fontSize: 22 }} />
        </Badge>
      </IconButton>

      <Popover
        open={listOpen}
        anchorEl={bell.current}
        onClose={closeList}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-labelledby': 'latest-alerts',
            sx: {
              display: 'flex',
              flexDirection: 'column',
              mt: 0.5,
              width: 390,
              maxWidth: 'calc(100vw - 32px)',
              maxHeight: 'min(560px, calc(100dvh - 90px))',
              boxShadow: '0 12px 28px rgba(16,24,40,0.12)',
            },
          },
        }}
      >
        <Box sx={{ px: 2, pt: 1.75, pb: 1.25, borderBottom: 1, borderColor: 'divider' }}>
          <Typography variant="h2" id="latest-alerts">
            Latest alerts
          </Typography>
          <Typography variant="caption" component="p">
            {hasPermission(user.role, 'alerts.assign.any')
              ? 'All open alerts, newest first.'
              : 'Open alerts that are yours or not claimed yet.'}
          </Typography>
        </Box>
        {stale && (
          <Alert severity="warning" sx={{ m: 1.5, mb: items.length ? 0.5 : 1.5 }}>
            New alerts cannot be checked right now. This page keeps trying.
          </Alert>
        )}
        {!stale && !items.length && (
          <Typography variant="body2" sx={{ px: 2, py: 3, textAlign: 'center' }}>
            {data ? 'No open alerts right now.' : 'Loading alerts…'}
          </Typography>
        )}
        {items.length > 0 && (
          <List disablePadding sx={{ overflowY: 'auto' }}>
            {items.map((item) => (
              <ListItem key={item.id} disablePadding divider>
                <ListItemButton
                  component={Link}
                  to={alertLink(item)}
                  onClick={closeList}
                  sx={{ borderRadius: 0, alignItems: 'flex-start', gap: 1.25, px: 2, py: 1.25 }}
                >
                  <Box sx={{ width: 8, flexShrink: 0, lineHeight: '21px' }}>
                    {item.unseen && <UnseenDot />}
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {item.customerName}
                    </Typography>
                    <Typography variant="caption" component="p">
                      {alertReasons(item)}
                    </Typography>
                    <Typography
                      variant="caption"
                      component="p"
                      sx={{ '&::first-letter': { textTransform: 'uppercase' } }}
                    >
                      {item.unseen
                        ? `${news(item)}, ${timeAgo(item.lastActivityAt)}`
                        : timeAgo(item.lastActivityAt)}
                    </Typography>
                  </Box>
                  <AlertLevel level={item.level} />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        )}
        <Box sx={{ p: 1 }}>
          <Button component={Link} to="/alerts" onClick={closeList} fullWidth>
            Open alert queue
          </Button>
        </Box>
      </Popover>

      {/* At the bottom, because pages keep their main buttons at the top right. */}
      <Snackbar
        key={arrived[0]?.position ?? 'none'}
        open={arrived.length > 0 && !listOpen}
        autoHideDuration={10_000}
        onClose={(_event, reason) => {
          if (reason !== 'clickaway') setArrived([]);
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        slots={{ transition: Fade }}
        sx={{ right: { lg: 32 } }}
      >
        <Paper
          sx={{
            width: { xs: '100%', sm: 360 },
            p: 2,
            boxShadow: '0 12px 28px rgba(16,24,40,0.14)',
          }}
        >
          <Stack direction="row" alignItems="flex-start" gap={1.25}>
            <UiIcon name="bell" sx={{ fontSize: 20, color: 'primary.main', mt: 0.1 }} />
            <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {single ? news(single) : `${arrived.length} alerts need a look`}
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.25 }}>
                {others > 0 ? `${names} and ${others} more` : names}
              </Typography>
              {single && (
                <Typography variant="caption" component="p">
                  {alertReasons(single)}
                </Typography>
              )}
              <Stack direction="row" alignItems="center" gap={1} sx={{ mt: 1 }}>
                {single ? (
                  <Button
                    component={Link}
                    to={alertLink(single)}
                    size="small"
                    variant="contained"
                    onClick={() => setArrived([])}
                  >
                    View alert
                  </Button>
                ) : (
                  <Button size="small" variant="contained" onClick={openList}>
                    Show them
                  </Button>
                )}
                {single && <AlertLevel level={single.level} />}
              </Stack>
            </Box>
            <IconButton
              size="small"
              aria-label="Dismiss"
              onClick={() => setArrived([])}
              sx={{ mt: -0.5, mr: -0.5 }}
            >
              <UiIcon name="close" sx={{ fontSize: 18 }} />
            </IconButton>
          </Stack>
        </Paper>
      </Snackbar>

      {/* Always present, because screen readers only announce changes inside a known region. */}
      <Box aria-live="polite" sx={visuallyHidden}>
        {single
          ? `${news(single)}: ${single.customerName}, ${single.level.toLowerCase()} risk`
          : arrived.length > 0 && `${arrived.length} alerts need a look`}
      </Box>
    </>
  );
}
