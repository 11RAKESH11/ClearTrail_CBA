import { formatPaise, maskAccountNumber, OCCUPATIONS } from '@cleartrail/core';
import {
  Box,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useState, type ReactNode } from 'react';
import type { CustomerDetail } from '../api/customers';
import { AccountStatementDialog } from './AccountStatementDialog';
import { EmptyState, Section, StatusChip } from './Page';

export function CustomerDetails({
  customer,
  statements = false,
  actions,
}: {
  customer: CustomerDetail;
  statements?: boolean;
  actions?: ReactNode;
}) {
  const [statementId, setStatementId] = useState<string | null>(null);
  const statementAccount = customer.accounts.find(({ id }) => id === statementId);
  const occupation = OCCUPATIONS.find(({ code }) => code === customer.occupationCode);
  const fields = [
    ['Email', customer.email],
    ['Phone', customer.phone],
    ['Occupation', occupation?.label],
    [
      'Declared monthly turnover',
      customer.declaredMonthlyTurnoverPaise === undefined
        ? undefined
        : formatPaise(customer.declaredMonthlyTurnoverPaise),
    ],
    ['KYC status', customer.kycStatus === 'DECLARED' ? 'Declared' : undefined],
  ] as const;

  return (
    <Stack spacing={2.5}>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        justifyContent="space-between"
        alignItems={{ md: 'center' }}
        gap={1.5}
      >
        <Typography variant="h2" sx={{ fontSize: '1.25rem' }}>
          {customer.fullName}
        </Typography>
        {actions && (
          <Stack direction="row" flexWrap="wrap" gap={1}>
            {actions}
          </Stack>
        )}
      </Stack>
      {customer.kycStatus && (
        <Section title="Declaration">
          <Box
            component="dl"
            sx={{
              display: 'grid',
              gap: 2,
              m: 0,
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            }}
          >
            {fields.map(([label, value]) => (
              <Box key={label} sx={{ minWidth: 0 }}>
                <Typography component="dt" variant="caption" color="text.secondary">
                  {label}
                </Typography>
                <Typography
                  component="dd"
                  variant="body2"
                  sx={{ m: 0, fontWeight: 500, overflowWrap: 'anywhere' }}
                >
                  {value ?? '—'}
                </Typography>
              </Box>
            ))}
          </Box>
        </Section>
      )}
      <Section flush title="Accounts">
        {customer.accounts.length === 0 ? (
          <EmptyState>No accounts.</EmptyState>
        ) : (
          <TableContainer>
            <Table size="small" aria-label="Customer accounts">
              <TableHead>
                <TableRow>
                  <TableCell>Account number</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell align="right">Balance</TableCell>
                  <TableCell>Status</TableCell>
                  {statements && <TableCell>Statement</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {customer.accounts.map((account) => (
                  <TableRow key={account.id}>
                    <TableCell component="th" scope="row">
                      {account.number}
                    </TableCell>
                    <TableCell>{account.type === 'SAVINGS' ? 'Savings' : 'Current'}</TableCell>
                    <TableCell align="right">{formatPaise(account.balancePaise)}</TableCell>
                    <TableCell>
                      {account.closedAt ? (
                        <StatusChip label="Closed" />
                      ) : account.restriction === 'NONE' ? (
                        <StatusChip label="Open" tone="success" />
                      ) : (
                        <StatusChip label="Restricted. Contact the bank." tone="warning" />
                      )}
                    </TableCell>
                    {statements && (
                      <TableCell>
                        <Button
                          size="small"
                          onClick={() => setStatementId(account.id)}
                          aria-label={`Statement for account ${maskAccountNumber(account.number)}`}
                        >
                          Statement
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Section>
      {statements && statementAccount && (
        <AccountStatementDialog
          accountId={statementAccount.id}
          accountNumber={maskAccountNumber(statementAccount.number)}
          close={() => setStatementId(null)}
        />
      )}
    </Stack>
  );
}
