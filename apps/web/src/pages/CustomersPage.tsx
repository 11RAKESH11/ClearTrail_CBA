import { CUSTOMER_RISK_RATINGS } from '@cleartrail/core';
import { Alert, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { useCustomerDetail, type CustomerDetail } from '../api/customers';
import { useUser } from '../auth/AuthProvider';
import { CustomerDetails } from '../components/CustomerDetails';
import { CustomerRiskPanel } from '../components/CustomerRiskPanel';
import { CustomerSearch } from '../components/CustomerSearch';
import { CustomerTwoStep } from '../components/CustomerTwoStep';
import { PageHeader } from '../components/Page';

function OpenCustomerAccount({ customer }: { customer: CustomerDetail }) {
  const user = useUser();
  const queryClient = useQueryClient();
  const [type, setType] = useState('SAVINGS');
  const opening = useMutation({
    mutationFn: () =>
      api('/accounts', {
        method: 'POST',
        body: { customerId: customer.id, type },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customer-detail', user.id, customer.id] });
      void queryClient.invalidateQueries({ queryKey: ['customer-search', user.id] });
    },
  });

  function openAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    opening.mutate();
  }

  const atLimit = customer.accounts.filter((account) => !account.closedAt).length >= 5;
  return (
    <Paper sx={{ p: 2.5, maxWidth: 560 }}>
      <Stack component="form" spacing={2} onSubmit={openAccount}>
        <Typography variant="h2">Open an account</Typography>
        {opening.isError && (
          <Alert severity="error">
            {opening.error instanceof ApiError ? opening.error.message : 'Could not open account.'}
          </Alert>
        )}
        {opening.isSuccess && <Alert severity="success">Account opened.</Alert>}
        {atLimit ? (
          <Typography>The customer has reached the limit of five open accounts.</Typography>
        ) : (
          <Stack spacing={2} direction={{ xs: 'column', sm: 'row' }}>
            <TextField
              select
              label="Account type"
              value={type}
              disabled={opening.isPending}
              sx={{ minWidth: 160 }}
              onChange={(event) => setType(event.target.value)}
            >
              <MenuItem value="SAVINGS">Savings</MenuItem>
              <MenuItem value="CURRENT">Current</MenuItem>
            </TextField>
            <Button
              type="submit"
              variant="contained"
              disabled={opening.isPending}
              sx={{ flexShrink: 0 }}
            >
              {opening.isPending ? 'Opening…' : 'Open account'}
            </Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

export function CustomersPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customerId');
  const initialRisk = CUSTOMER_RISK_RATINGS.find((rating) => rating === params.get('risk'));
  const detail = useCustomerDetail(customerId);
  const teller = user.role === 'TELLER';

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title={teller ? 'Customer lookup' : 'Customers'}
        description={
          teller
            ? 'Search by name or account number.'
            : 'Search by name or account number, or filter by risk rating.'
        }
      />
      <CustomerSearch
        key={initialRisk}
        initialRisk={initialRisk}
        onSelect={(customer) =>
          setParams((current) => {
            const next = new URLSearchParams(current);
            next.set('customerId', customer.id);
            return next;
          })
        }
      />
      {customerId && detail.isPending && <Typography role="status">Loading customer…</Typography>}
      {detail.isError && (
        <Alert
          severity="error"
          action={<Button onClick={() => void detail.refetch()}>Retry</Button>}
        >
          {detail.error instanceof ApiError ? detail.error.message : 'Could not load the customer.'}
        </Alert>
      )}
      {detail.data && (
        <>
          <CustomerDetails
            customer={detail.data}
            statements={!teller}
            actions={
              teller ? (
                <Button component={Link} to={`/cash?${params}`} variant="contained">
                  Post a cash transaction
                </Button>
              ) : (
                <>
                  <Button
                    component={Link}
                    to={`/alerts?customer=${detail.data.id}`}
                    variant="outlined"
                  >
                    View customer alerts
                  </Button>
                  <Button
                    component={Link}
                    to={`/dashboard?view=transactions&customerId=${detail.data.id}`}
                    variant="outlined"
                  >
                    View customer transactions
                  </Button>
                  <Button
                    component={Link}
                    to={`/cases?customerId=${detail.data.id}`}
                    variant="outlined"
                  >
                    View customer cases
                  </Button>
                </>
              )
            }
          />
          {!teller && <CustomerRiskPanel key={detail.data.id} customerId={detail.data.id} />}
          {teller && (
            <OpenCustomerAccount key={`account-${detail.data.id}`} customer={detail.data} />
          )}
          {teller && <CustomerTwoStep key={`two-step-${detail.data.id}`} customer={detail.data} />}
        </>
      )}
    </Stack>
  );
}
