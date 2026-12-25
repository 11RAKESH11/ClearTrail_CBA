import { CUSTOMER_RISK_RATINGS, type CustomerRiskRating } from '@cleartrail/core';
import {
  Alert,
  Button,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import type { CustomerSummary } from '../api/customers';
import { useUser } from '../auth/AuthProvider';
import { AlertLevel } from './AlertDetailPanel';
import { EmptyState } from './Page';

interface CustomerSearchProps {
  onSelect(customer: CustomerSummary): void;
  initialRisk?: CustomerRiskRating;
}

export function CustomerSearch({ onSelect, initialRisk }: CustomerSearchProps) {
  const user = useUser();
  const canViewRisk = user.role === 'INVESTIGATOR' || user.role === 'SUPERVISOR';
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [riskInput, setRiskInput] = useState<CustomerRiskRating | ''>(initialRisk ?? '');
  const [risk, setRisk] = useState<CustomerRiskRating | ''>(initialRisk ?? '');
  const [page, setPage] = useState(0);

  const results = useQuery({
    queryKey: ['customer-search', user.id, query, page, risk],
    enabled: Boolean(query || (canViewRisk && risk)),
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page + 1) });
      if (query) params.set('q', query);
      if (canViewRisk && risk) params.set('risk', risk);
      return api<{ items: CustomerSummary[]; total: number }>(`/customers?${params}`);
    },
  });

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextQuery = input.trim();
    if (!(canViewRisk && riskInput) && nextQuery.length < 2) return;
    if (nextQuery.length === 1) return;
    if (nextQuery === query && riskInput === risk && page === 0) {
      void results.refetch();
      return;
    }
    setQuery(nextQuery);
    setRisk(canViewRisk ? riskInput : '');
    setPage(0);
  }

  return (
    <Stack spacing={2}>
      <Paper sx={{ p: 2 }}>
        <Stack
          component="form"
          onSubmit={search}
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
        >
          <TextField
            label="Customer name or account number"
            fullWidth
            value={input}
            slotProps={{ htmlInput: { maxLength: 100 } }}
            onChange={(event) => setInput(event.target.value)}
          />
          {canViewRisk && (
            <TextField
              label="Customer rating"
              select
              sx={{ minWidth: 160 }}
              value={riskInput}
              onChange={(event) => setRiskInput(event.target.value as CustomerRiskRating | '')}
            >
              <MenuItem value="">All ratings</MenuItem>
              {CUSTOMER_RISK_RATINGS.map((rating) => (
                <MenuItem key={rating} value={rating}>
                  {rating[0] + rating.slice(1).toLowerCase()}
                </MenuItem>
              ))}
            </TextField>
          )}
          <Button
            type="submit"
            variant="contained"
            disabled={input.trim().length < 2 && !(canViewRisk && riskInput && !input.trim())}
          >
            Search
          </Button>
        </Stack>
      </Paper>
      {results.isFetching && <Typography role="status">Searching for customers…</Typography>}
      {results.isError && (
        <Alert
          severity="error"
          action={<Button onClick={() => void results.refetch()}>Retry</Button>}
        >
          {results.error instanceof ApiError
            ? results.error.message
            : 'Could not find customers. Try again.'}
        </Alert>
      )}
      {results.data?.items.length === 0 && (
        <Paper>
          <EmptyState>No customers found.</EmptyState>
        </Paper>
      )}
      {results.data && results.data.items.length > 0 && (
        <Paper sx={{ overflow: 'hidden' }}>
          <TableContainer>
            <Table size="small" aria-label="Customer search results">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Accounts</TableCell>
                  {canViewRisk && <TableCell>Customer rating</TableCell>}
                  <TableCell align="right">Action</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {results.data.items.map((customer) => (
                  <TableRow key={customer.id}>
                    <TableCell component="th" scope="row">
                      {customer.fullName}
                    </TableCell>
                    <TableCell>{customer.accountNumbers.join(', ') || 'None'}</TableCell>
                    {canViewRisk && (
                      <TableCell>
                        {customer.risk ? <AlertLevel level={customer.risk} /> : 'Not available'}
                      </TableCell>
                    )}
                    <TableCell align="right">
                      <Button
                        size="small"
                        aria-label={`Select ${customer.fullName}`}
                        onClick={() => onSelect(customer)}
                      >
                        Select
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={results.data.total}
            page={page}
            rowsPerPage={25}
            rowsPerPageOptions={[]}
            onPageChange={(_event, nextPage) => setPage(nextPage)}
          />
        </Paper>
      )}
    </Stack>
  );
}
