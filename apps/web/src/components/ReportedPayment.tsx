import { BANKS, formatPaise, PAYMENT_REPORT_STATEMENTS } from '@cleartrail/core';
import { Box, Button, Link as MuiLink, Stack, Typography } from '@mui/material';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  istDate,
  RESTRICTION_STATES,
  type AlertAccount,
  type RestrictionState,
} from '../api/alerts';
import type { ReportedPayment as Report } from '../api/paymentReports';
import { Facts } from './Page';
import { PaymentRefund } from './PaymentRefund';
import { RequestWaiting } from './RequestWaiting';
import { RestrictionRequestForm } from './RestrictionRequestForm';

const time = (date: string) => `${istDate.format(new Date(date))} IST`;
const accountName = ({ type, number }: AlertAccount) =>
  `${type === 'SAVINGS' ? 'Savings' : 'Current'} ${number}`;

function CustomerLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <MuiLink component={Link} to={`/customers?customerId=${id}`} sx={{ fontWeight: 600 }}>
      {children}
    </MuiLink>
  );
}

/**
 * What a customer said about a payment they sent, where the money is now, and the requests that
 * can follow: stop the receiver from moving it on, give it back, or open the sender's locked
 * accounts again.
 */
export function ReportedPayment({
  report,
  openCase,
  onChanged,
}: {
  report: Report;
  /** The case this is shown in. It keeps a record of requests about its own customer. */
  openCase?: { id: string; customerId: string };
  onChanged(): void;
}) {
  const { sender, payment, receiver } = report;
  const { account } = receiver;
  const [request, setRequest] = useState<{
    accounts: AlertAccount[];
    customerId: string;
    target: RestrictionState;
  } | null>(null);
  const unlockable = sender.restrictedAccounts.filter(({ requestPending }) => !requestPending);
  const bank = BANKS[receiver.bankCode];

  return (
    <Stack spacing={2}>
      <Box sx={{ overflowWrap: 'anywhere' }}>
        <Typography variant="body2">
          <CustomerLink id={sender.id}>{sender.name}</CustomerLink> reported this payment on{' '}
          {time(report.reportedAt)}
        </Typography>
        <Typography component="h3" sx={{ mt: 0.5, fontSize: '1.125rem', fontWeight: 600 }}>
          “{PAYMENT_REPORT_STATEMENTS[report.reason]}”
        </Typography>
        {report.note && (
          <Typography sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>{report.note}</Typography>
        )}
      </Box>

      <Box
        sx={{
          display: 'grid',
          columnGap: 4,
          rowGap: 2,
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
          borderTop: 1,
          borderColor: 'divider',
          pt: 2,
        }}
      >
        <Box>
          <Typography variant="body2" component="h4" sx={{ m: 0, fontWeight: 600 }}>
            The payment
          </Typography>
          <Facts
            items={[
              ['Amount', formatPaise(payment.amountPaise)],
              ['Sent', time(payment.postedAt)],
              ['Payee name', receiver.payeeName ?? 'None'],
              ['To account', `${bank} ${receiver.accountNumber}`],
            ]}
          />
        </Box>
        <Box>
          <Typography variant="body2" component="h4" sx={{ m: 0, fontWeight: 600 }}>
            The account that received it
          </Typography>
          {account ? (
            <Facts
              items={[
                [
                  'Holder',
                  <CustomerLink key="holder" id={account.holder.id}>
                    {account.holder.name}
                  </CustomerLink>,
                ],
                ['Balance now', formatPaise(account.balancePaise)],
                ['Sent out since', formatPaise(account.sentSincePaise)],
                ['State', account.closedAt ? 'Closed' : RESTRICTION_STATES[account.restriction]],
              ]}
            />
          ) : (
            <Typography variant="body2" sx={{ mt: 0.75 }}>
              It is at {bank}, so it cannot be checked or frozen from here.
            </Typography>
          )}
        </Box>
      </Box>

      {account && !account.closedAt && (
        <>
          {account.requestPending ? (
            <RequestWaiting>
              A request about {account.holder.name}’s account waits for a supervisor.
            </RequestWaiting>
          ) : (
            account.restriction === 'NONE' && (
              <Button
                variant="contained"
                sx={{ alignSelf: 'start' }}
                onClick={() =>
                  setRequest({
                    accounts: [account],
                    customerId: account.holder.id,
                    target: 'DEBIT',
                  })
                }
              >
                Request freeze for {account.holder.name}
              </Button>
            )
          )}
        </>
      )}
      {account && (
        <PaymentRefund
          report={report}
          account={account}
          caseId={openCase?.id}
          onChanged={onChanged}
        />
      )}

      {sender.restrictedAccounts.length > 0 && (
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ sm: 'center' }}
          gap={1}
          sx={{ borderTop: 1, borderColor: 'divider', pt: 2 }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {sender.accountsLocked > 0
                ? `${sender.name} locked their own ${sender.accountsLocked === 1 ? 'account' : 'accounts'}`
                : `${sender.name}’s ${sender.restrictedAccounts.length === 1 ? 'account is' : 'accounts are'} restricted`}
            </Typography>
            {sender.restrictedAccounts.map((item) => (
              <Typography key={item.id} variant="body2">
                {accountName(item)} · {RESTRICTION_STATES[item.restriction]}
              </Typography>
            ))}
            {unlockable.length < sender.restrictedAccounts.length && (
              <RequestWaiting>A request waits for a supervisor.</RequestWaiting>
            )}
          </Box>
          {unlockable.length > 0 && (
            <Button
              variant="outlined"
              sx={{ alignSelf: { xs: 'start', sm: 'center' }, flexShrink: 0 }}
              onClick={() =>
                setRequest({ accounts: unlockable, customerId: sender.id, target: 'NONE' })
              }
            >
              Request unlock
            </Button>
          )}
        </Stack>
      )}

      <Typography variant="body2" sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
        This is what the customer says, not proof.
        {account && ' Check both sides before you decide.'}
      </Typography>

      {request && (
        <RestrictionRequestForm
          accounts={request.accounts}
          suggested={request.target}
          {...(openCase?.customerId === request.customerId
            ? { caseId: openCase.id }
            : { alertId: report.alertId })}
          onClose={() => {
            setRequest(null);
            onChanged();
          }}
        />
      )}
    </Stack>
  );
}
