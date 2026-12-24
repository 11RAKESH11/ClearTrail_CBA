import { formatPaise } from '@cleartrail/core';
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api/client';
import { useCustomerDetail } from '../api/customers';
import { useUser } from '../auth/AuthProvider';
import { CustomerSearch } from '../components/CustomerSearch';
import { EmptyState, Facts, PageHeader, Section, StatusChip } from '../components/Page';

interface NetworkNode {
  id: string;
  number: string;
  customerName: string;
  depth: number;
  type: 'SAVINGS' | 'CURRENT';
}

interface NetworkEdge {
  sourceAccountId: string;
  targetAccountId: string;
  count: number;
  amountPaise: number;
  firstPostedAt: string;
  lastPostedAt: string;
  onCycle: boolean;
}

type LinkType = 'SHARED_PHONE' | 'SHARED_BENEFICIARY';
interface AttributeLink {
  sourceAccountId: string;
  targetAccountId: string;
  kind: LinkType;
}

interface AccountNetwork {
  rootAccountId: string;
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  attributeLinks: AttributeLink[];
  truncated: boolean;
}

const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const label = (node?: NetworkNode) => (node ? `${node.customerName} · ${node.number}` : 'Account');
const linkLabels: Record<LinkType, string> = {
  SHARED_PHONE: 'Shared phone',
  SHARED_BENEFICIARY: 'Shared beneficiary',
};
const linkColors: Record<LinkType, string> = {
  SHARED_PHONE: '#216762',
  SHARED_BENEFICIARY: '#b5179e',
};
const flowColor = '#6a39f5';
const cycleColor = '#ad4900';
const nodeWidth = 164;
const nodeHeight = 42;
const columnGap = 42;
const rowGap = 22;
const margin = 24;
const rowsPerColumn = 12;

const istDate = (timestamp: number) => new Date(timestamp + 19_800_000).toISOString().slice(0, 10);

export function NetworkPage() {
  const user = useUser();
  const [search, setSearch] = useSearchParams();
  const rootId = search.get('accountId') ?? '';
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(rootId);
  const [from, setFrom] = useState(search.get('from') ?? istDate(Date.now() - 29 * 86_400_000));
  const [to, setTo] = useState(search.get('to') ?? istDate(Date.now()));
  const [depth, setDepth] = useState(search.get('depth') ?? '2');
  const [filterError, setFilterError] = useState('');
  const customer = useCustomerDetail(customerId);

  const params = new URLSearchParams(search);
  params.delete('accountId');
  const network = useQuery({
    queryKey: ['account-network', user.id, rootId, params.toString()],
    enabled: Boolean(rootId),
    queryFn: () => api<AccountNetwork>(`/network/accounts/${encodeURIComponent(rootId)}?${params}`),
  });
  const accounts = customer.data?.accounts ?? [];
  const previousRoot = network.data?.nodes.find((node) => node.id === rootId);
  const rootOption = rootId && !accounts.some((item) => item.id === rootId);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const elapsed = Date.parse(to) - Date.parse(from);
    if (elapsed < 0 || elapsed >= 90 * 86_400_000) {
      setFilterError('Choose a date range of up to 90 days.');
      return;
    }
    setFilterError('');
    setSearch({ accountId, from, to, depth });
  }

  function explore(id: string) {
    setAccountId(id);
    setSearch({ ...Object.fromEntries(params), accountId: id });
  }

  return (
    <Stack spacing={2.5}>
      <PageHeader title="Network" description="Trace how money moves between accounts." />
      <CustomerSearch
        onSelect={(found) => {
          setCustomerId(found.id);
          setAccountId('');
          setFilterError('');
        }}
      />
      {customer.isError && <Alert severity="error">{customer.error.message}</Alert>}
      {customerId && customer.isPending && <Typography role="status">Loading accounts…</Typography>}
      {customer.data?.accounts.length === 0 && (
        <Typography>This customer has no accounts.</Typography>
      )}
      {(accounts.length > 0 || rootId) && (
        <Paper sx={{ p: 2 }}>
          <Stack component="form" onSubmit={apply} spacing={2}>
            {filterError && <Alert severity="error">{filterError}</Alert>}
            <Box
              sx={{
                display: 'grid',
                gap: 1.5,
                gridTemplateColumns: {
                  xs: 'minmax(0, 1fr)',
                  sm: 'repeat(2, minmax(0, 1fr))',
                  lg: 'minmax(0, 2fr) repeat(3, minmax(0, 1fr)) auto',
                },
              }}
            >
              <TextField
                required
                label="Starting account"
                select
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
              >
                {rootOption && (
                  <MenuItem value={rootId}>
                    {previousRoot ? label(previousRoot) : 'Current account'}
                  </MenuItem>
                )}
                {accounts.map((account) => (
                  <MenuItem key={account.id} value={account.id}>
                    {customer.data?.fullName} · •••• {account.number.slice(-4)} ·{' '}
                    {account.type === 'SAVINGS' ? 'Savings' : 'Current'}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                required
                label="From date (IST)"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                required
                label="To date (IST)"
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                select
                label="Depth"
                value={depth}
                onChange={(event) => setDepth(event.target.value)}
              >
                <MenuItem value="1">1 hop</MenuItem>
                <MenuItem value="2">2 hops</MenuItem>
                <MenuItem value="3">3 hops</MenuItem>
              </TextField>
              <Button type="submit" variant="contained" disabled={!accountId}>
                View network
              </Button>
            </Box>
          </Stack>
        </Paper>
      )}
      {rootId && network.isPending && <Typography role="status">Loading network…</Typography>}
      {network.isError && (
        <Alert
          severity="error"
          action={<Button onClick={() => void network.refetch()}>Retry</Button>}
        >
          {network.error.message}
        </Alert>
      )}
      {network.data && (
        <NetworkExplorer
          key={network.data.rootAccountId}
          network={network.data}
          onExplore={explore}
        />
      )}
    </Stack>
  );
}

function NetworkExplorer({
  network,
  onExplore,
}: {
  network: AccountNetwork;
  onExplore(id: string): void;
}) {
  const [inspectedId, setInspectedId] = useState(network.rootAccountId);
  const nodes = useMemo(
    () => new Map(network.nodes.map((node) => [node.id, node])),
    [network.nodes],
  );
  const inspected = nodes.get(inspectedId) ?? nodes.get(network.rootAccountId);
  const flows =
    inspected &&
    network.edges.filter(
      (edge) => edge.sourceAccountId === inspected.id || edge.targetAccountId === inspected.id,
    );
  return (
    <Stack spacing={2}>
      {network.truncated && (
        <Alert severity="warning">
          The network reached its display limit. Narrow the dates or depth to see a smaller area.
        </Alert>
      )}
      {network.edges.length === 0 ? (
        <Paper>
          <EmptyState>No transfers found in this date range.</EmptyState>
        </Paper>
      ) : (
        <>
          <Section
            flush
            title={
              <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                Fund flow
              </Box>
            }
            action={
              <Stack direction="row" columnGap={2} flexWrap="wrap" justifyContent="end">
                {(
                  [
                    ['Transfer', flowColor, 'solid', true],
                    [
                      'Detected cycle',
                      cycleColor,
                      'solid',
                      network.edges.some((edge) => edge.onCycle),
                    ],
                    [
                      'Shared phone',
                      linkColors.SHARED_PHONE,
                      'dashed',
                      network.attributeLinks.some((link) => link.kind === 'SHARED_PHONE'),
                    ],
                    [
                      'Shared beneficiary',
                      linkColors.SHARED_BENEFICIARY,
                      'dashed',
                      network.attributeLinks.some((link) => link.kind === 'SHARED_BENEFICIARY'),
                    ],
                  ] as const
                ).map(
                  ([name, color, line, shown]) =>
                    shown && (
                      <Stack key={name} direction="row" alignItems="center" gap={0.75}>
                        <Box
                          aria-hidden
                          sx={{ width: 20, borderTop: `2px ${line} ${color}`, flexShrink: 0 }}
                        />
                        <Typography variant="caption">{name}</Typography>
                      </Stack>
                    ),
                )}
              </Stack>
            }
          >
            <Stack direction={{ xs: 'column', lg: 'row' }}>
              <NetworkDiagram
                network={network}
                inspectedId={inspected?.id ?? ''}
                onInspect={setInspectedId}
              />
              {inspected && (
                <Box
                  sx={{
                    p: 2.5,
                    width: { lg: 280 },
                    flexShrink: 0,
                    borderColor: 'divider',
                    borderStyle: 'solid',
                    borderWidth: { xs: '1px 0 0', lg: '0 0 0 1px' },
                  }}
                >
                  <Typography variant="h3">{inspected.customerName}</Typography>
                  <Facts
                    items={[
                      ['Account', inspected.number],
                      ['Type', inspected.type === 'SAVINGS' ? 'Savings' : 'Current'],
                      ['Connected flows', String(flows?.length ?? 0)],
                    ]}
                  />
                  {inspected.id !== network.rootAccountId && (
                    <Button
                      variant="outlined"
                      fullWidth
                      sx={{ mt: 1.5 }}
                      onClick={() => onExplore(inspected.id)}
                    >
                      Explore account
                    </Button>
                  )}
                </Box>
              )}
            </Stack>
          </Section>
          <Section flush title="Transfers">
            <TableContainer>
              <Table size="small" aria-label="Network transfers">
                <TableHead>
                  <TableRow>
                    <TableCell>From</TableCell>
                    <TableCell>To</TableCell>
                    <TableCell align="right">Total</TableCell>
                    <TableCell align="right">Transfers</TableCell>
                    <TableCell>First posted (IST)</TableCell>
                    <TableCell>Last posted (IST)</TableCell>
                    <TableCell>Evidence</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {network.edges.map((edge) => (
                    <TableRow key={`${edge.sourceAccountId}:${edge.targetAccountId}`}>
                      <TableCell component="th" scope="row">
                        {label(nodes.get(edge.sourceAccountId))}
                      </TableCell>
                      <TableCell>{label(nodes.get(edge.targetAccountId))}</TableCell>
                      <TableCell align="right">{formatPaise(edge.amountPaise)}</TableCell>
                      <TableCell align="right">{edge.count}</TableCell>
                      <TableCell>{dateTime.format(new Date(edge.firstPostedAt))}</TableCell>
                      <TableCell>{dateTime.format(new Date(edge.lastPostedAt))}</TableCell>
                      <TableCell>
                        {edge.onCycle && <StatusChip label="Detected cycle" tone="warning" />}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Section>
        </>
      )}
      {network.attributeLinks.length > 0 && (
        <TableContainer component={Paper}>
          <Table size="small" aria-label="Shared attributes">
            <TableHead>
              <TableRow>
                <TableCell>Account</TableCell>
                <TableCell>Linked account</TableCell>
                <TableCell>Shared attribute</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {network.attributeLinks.map((link) => (
                <TableRow key={`${link.sourceAccountId}:${link.targetAccountId}:${link.kind}`}>
                  <TableCell component="th" scope="row">
                    {label(nodes.get(link.sourceAccountId))}
                  </TableCell>
                  <TableCell>{label(nodes.get(link.targetAccountId))}</TableCell>
                  <TableCell>{linkLabels[link.kind]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Stack>
  );
}

type Point = { x: number; y: number };

function nodePositions(nodes: NetworkNode[]) {
  const positions = new Map<string, Point>();
  let offset = 0;
  let maxRows = 1;
  const depths = [...new Set(nodes.map((node) => node.depth))].sort((a, b) => a - b);
  for (const depth of depths) {
    const level = nodes.filter((node) => node.depth === depth);
    for (const [index, node] of level.entries()) {
      const row = index % rowsPerColumn;
      const column = offset + Math.floor(index / rowsPerColumn);
      positions.set(node.id, {
        x: margin + column * (nodeWidth + columnGap),
        y: margin + row * (nodeHeight + rowGap),
      });
      maxRows = Math.max(maxRows, row + 1);
    }
    offset += Math.ceil(level.length / rowsPerColumn);
  }
  return {
    positions,
    width: 2 * margin + Math.max(1, offset) * (nodeWidth + columnGap) - columnGap,
    height: 2 * margin + maxRows * (nodeHeight + rowGap) - rowGap,
  };
}

function drawLink(
  context: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  arrow: boolean,
  emphasis = false,
) {
  const start = { x: from.x + nodeWidth / 2, y: from.y + nodeHeight / 2 };
  const end = { x: to.x + nodeWidth / 2, y: to.y + nodeHeight / 2 };
  const x = end.x - start.x;
  const y = end.y - start.y;
  const length = Math.hypot(x, y);
  if (length === 0) return;
  const ratio = 1 / Math.max(Math.abs(x) / (nodeWidth / 2 + 3), Math.abs(y) / (nodeHeight / 2 + 3));
  const tip = { x: end.x - x * ratio, y: end.y - y * ratio };
  const bend = arrow ? 10 : color === linkColors.SHARED_PHONE ? -12 : -26;
  context.strokeStyle = color;
  context.fillStyle = color;
  // Many accounts can share something, so these lines stay quieter than the money.
  context.globalAlpha = arrow ? 1 : 0.7;
  context.lineWidth = emphasis ? 3 : arrow ? 1.5 : 1;
  context.setLineDash(arrow ? [] : [5, 5]);
  const cx = (start.x + tip.x) / 2 - (y / length) * bend;
  const cy = (start.y + tip.y) / 2 + (x / length) * bend;
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.quadraticCurveTo(cx, cy, tip.x, tip.y);
  context.stroke();
  if (!arrow) return;
  const angle = Math.atan2(tip.y - cy, tip.x - cx);
  context.beginPath();
  context.moveTo(tip.x, tip.y);
  context.lineTo(
    tip.x - 9 * Math.cos(angle - Math.PI / 6),
    tip.y - 9 * Math.sin(angle - Math.PI / 6),
  );
  context.lineTo(
    tip.x - 9 * Math.cos(angle + Math.PI / 6),
    tip.y - 9 * Math.sin(angle + Math.PI / 6),
  );
  context.closePath();
  context.fill();
}

function NetworkDiagram({
  network,
  inspectedId,
  onInspect,
}: {
  network: AccountNetwork;
  inspectedId: string;
  onInspect(id: string): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { positions, width, height } = useMemo(() => nodePositions(network.nodes), [network.nodes]);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    for (const link of network.attributeLinks) {
      const from = positions.get(link.sourceAccountId);
      const to = positions.get(link.targetAccountId);
      if (from && to) drawLink(context, from, to, linkColors[link.kind], false);
    }
    for (const edge of network.edges) {
      const from = positions.get(edge.sourceAccountId);
      const to = positions.get(edge.targetAccountId);
      if (from && to)
        drawLink(context, from, to, edge.onCycle ? cycleColor : flowColor, true, edge.onCycle);
    }
  }, [network, positions, width, height]);

  return (
    <Box sx={{ overflow: 'auto', flex: 1, minWidth: 0, maxHeight: 560, bgcolor: '#f9fafb' }}>
      <Box sx={{ position: 'relative', width, height }}>
        <canvas ref={canvas} width={width} height={height} aria-hidden="true" />
        {network.nodes.map((node) => {
          const point = positions.get(node.id);
          return (
            point && (
              <Button
                key={node.id}
                aria-label={`Inspect ${label(node)}`}
                aria-pressed={node.id === inspectedId}
                onClick={() => onInspect(node.id)}
                variant={node.id === inspectedId ? 'contained' : 'outlined'}
                sx={{
                  position: 'absolute',
                  left: point.x,
                  top: point.y,
                  width: nodeWidth,
                  height: nodeHeight,
                  fontSize: '0.75rem',
                  whiteSpace: 'normal',
                  lineHeight: 1.15,
                  ...(node.id !== inspectedId && {
                    bgcolor: 'background.paper',
                    borderColor: '#d0d5dd',
                    '&:hover': { bgcolor: '#f8f6ff', borderColor: 'primary.main' },
                  }),
                }}
              >
                <span>
                  {node.customerName}
                  <br />
                  {node.number}
                </span>
              </Button>
            )
          );
        })}
      </Box>
    </Box>
  );
}
