import {
  Box,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { PageHeader, Section, StatusChip, TwoColumns } from '../components/Page';
import {
  CONFIRMATION,
  FIRST_TEST,
  METHOD_NAMES,
  PATTERNS_FOUND,
  type Method,
  type ModelTest,
} from '../modelResults';

const percent = (value: number) => `${Math.round(value * 100)}%`;
const methods = Object.keys(METHOD_NAMES) as Method[];

function Share({ value }: { value: number }) {
  return (
    <Stack direction="row" alignItems="center" spacing={1.25}>
      <Box component="span" sx={{ width: 40, fontVariantNumeric: 'tabular-nums' }}>
        {percent(value)}
      </Box>
      <Box
        aria-hidden
        sx={{
          display: { xs: 'none', sm: 'block' },
          width: 96,
          height: 6,
          borderRadius: 3,
          bgcolor: '#eceef2',
        }}
      >
        <Box
          sx={{ width: percent(value), height: '100%', borderRadius: 3, bgcolor: 'primary.main' }}
        />
      </Box>
    </Stack>
  );
}

function TestResult({ title, test, text }: { title: string; test: ModelTest; text: string }) {
  return (
    <Section
      flush
      title={title}
      description={text}
      action={
        <StatusChip
          label={test.passed ? 'Passed' : 'Did not pass'}
          tone={test.passed ? 'success' : 'danger'}
        />
      }
    >
      <TableContainer>
        <Table size="small" aria-label={title}>
          <TableHead>
            <TableRow>
              <TableCell>Method</TableCell>
              <TableCell>Correct in the top 20</TableCell>
              <TableCell>New patterns found</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {methods.map((method) => {
              const tested = method === test.candidate;
              return (
                <TableRow key={method} sx={tested ? { bgcolor: '#f5f7ff' } : undefined}>
                  <TableCell component="th" scope="row" sx={{ fontWeight: tested ? 600 : 400 }}>
                    {METHOD_NAMES[method]}
                    {tested && ' (model being tested)'}
                  </TableCell>
                  <TableCell>
                    <Share value={test.precision[method]} />
                  </TableCell>
                  <TableCell>
                    {method === 'rules' ? 'Not applicable' : <Share value={test.unseen[method]} />}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Section>
  );
}

export function ModelResultsPage() {
  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Model results"
        description="How the ML score was tested, including the model that failed."
      />
      <TwoColumns
        main={
          <>
            <TestResult
              title="Second test: Isolation Forest"
              test={CONFIRMATION}
              text={`${CONFIRMATION.banks} new simulated banks with ${CONFIRMATION.suspicious} suspicious customers. This model is used in the app.`}
            />
            <TestResult
              title="First test: Gradient boosting"
              test={FIRST_TEST}
              text={`${FIRST_TEST.banks} simulated banks with ${FIRST_TEST.suspicious} suspicious customers. It was worse than simple statistics on new patterns, so it is not used.`}
            />
            <Section
              flush
              title="What Isolation Forest finds"
              description="Second test. Each pattern was left out of training, then looked for."
            >
              <TableContainer>
                <Table size="small" aria-label="What Isolation Forest finds">
                  <TableHead>
                    <TableRow>
                      <TableCell>Pattern</TableCell>
                      <TableCell align="right">Customers</TableCell>
                      <TableCell>Found in the top 20</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {PATTERNS_FOUND.map(([pattern, customers, found]) => (
                      <TableRow key={pattern}>
                        <TableCell component="th" scope="row">
                          {pattern}
                        </TableCell>
                        <TableCell align="right">{customers}</TableCell>
                        <TableCell>
                          <Share value={found} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Section>
          </>
        }
        aside={
          <>
            <Section title="How the score is used">
              <Stack component="ul" spacing={1} sx={{ m: 0, pl: 2.5 }}>
                <li>It shows how unusual a customer’s day was.</li>
                <li>Investigators can sort the alert queue by it.</li>
                <li>It never creates an alert, changes a rule score or restricts an account.</li>
              </Stack>
            </Section>
            <Section title="How it was tested">
              <Stack component="ul" spacing={1} sx={{ m: 0, pl: 2.5 }}>
                <li>The pass mark was written down before each test, and each test ran once.</li>
                <li>
                  To pass, a model had to beat simple statistics on average, both in the top 20 and
                  on patterns it had never been trained on.
                </li>
                <li>No model had seen the test banks before.</li>
              </Stack>
            </Section>
            <Section title="Limits">
              <Stack component="ul" spacing={1} sx={{ m: 0, pl: 2.5 }}>
                <li>
                  All the banks were simulated by the project team. These figures do not predict
                  results at a real bank.
                </li>
                <li>Isolation Forest passed on the second attempt, after another model failed.</li>
                <li>About 6 of its top 20 customers were innocent people who looked suspicious.</li>
                <li>It is weak on Profile mismatch and Fan-in, so the rules must cover those.</li>
              </Stack>
            </Section>
          </>
        }
      />
      <Typography variant="body2">
        A suspicious customer is one who carried out a simulated money-laundering pattern in the
        test month.
      </Typography>
    </Stack>
  );
}
