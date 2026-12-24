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
import { RING_STRENGTHS } from '../api/rings';
import { PageHeader, Section, StatusChip, TwoColumns } from '../components/Page';
import {
  CONFIRMATION,
  FIRST_TEST,
  METHOD_NAMES,
  PATTERNS_FOUND,
  RING_METHOD_NAMES,
  RING_TEST,
  type Method,
  type ModelTest,
} from '../modelResults';
import { digits } from '../theme';

const percent = (value: number) => `${Math.round(value * 100)}%`;
const methods = Object.keys(METHOD_NAMES) as Method[];
const ringMethods = Object.keys(RING_METHOD_NAMES) as (keyof typeof RING_METHOD_NAMES)[];

function Share({ value }: { value: number }) {
  return (
    <Stack direction="row" alignItems="center" spacing={1.25}>
      <Box component="span" sx={{ width: 40, ...digits }}>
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
                <TableRow key={method} sx={tested ? { bgcolor: '#f8f6ff' } : undefined}>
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
        description="How the ML score and the fraud ring finder were tested, including the model that failed."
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
            <Section
              flush
              title="Fraud ring finder"
              description={`${RING_TEST.banks} new simulated banks with ${RING_TEST.rings} hidden rings. Each method’s best groups were opened, up to four at each of five reviews. The finder is used in the app.`}
              action={
                <StatusChip
                  label={RING_TEST.passed ? 'Passed' : 'Did not pass'}
                  tone={RING_TEST.passed ? 'success' : 'danger'}
                />
              }
            >
              <TableContainer>
                <Table size="small" aria-label="Fraud ring finder">
                  <TableHead>
                    <TableRow>
                      <TableCell>Method</TableCell>
                      <TableCell>Rings found</TableCell>
                      <TableCell>Opened groups that were no ring</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {ringMethods.map((method) => {
                      const { found, opened, wrong } = RING_TEST.methods[method];
                      const tested = method === 'finder';
                      return (
                        <TableRow key={method} sx={tested ? { bgcolor: '#f8f6ff' } : undefined}>
                          <TableCell
                            component="th"
                            scope="row"
                            sx={{ fontWeight: tested ? 600 : 400 }}
                          >
                            {RING_METHOD_NAMES[method]}
                          </TableCell>
                          <TableCell>
                            <Share value={found / RING_TEST.rings} />
                          </TableCell>
                          <TableCell>
                            {wrong} of {opened}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Section>
            <Section
              flush
              title="What the strength of a ring means"
              description="Practice banks. How many of the groups found at each strength were real rings."
            >
              <TableContainer>
                <Table size="small" aria-label="What the strength of a ring means">
                  <TableHead>
                    <TableRow>
                      <TableCell>Strength</TableCell>
                      <TableCell align="right">Groups</TableCell>
                      <TableCell>Real rings</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {RING_STRENGTHS.map(({ label, groups, rings }) => (
                      <TableRow key={label}>
                        <TableCell component="th" scope="row">
                          {label}
                        </TableCell>
                        <TableCell align="right">{groups}</TableCell>
                        <TableCell>
                          <Share value={rings / groups} />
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
            <Section title="How the ring finder is used">
              <Stack component="ul" spacing={1} sx={{ m: 0, pl: 2.5 }}>
                <li>It lists groups of customers who seem to pass the same money along.</li>
                <li>Investigators review each group and can pin it to a case.</li>
                <li>It uses fixed calculations on payments. It is not a trained model.</li>
                <li>It never creates an alert, changes a score or restricts an account.</li>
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
                <li>
                  The ring finder missed about half of the rings where many people pay one person,
                  and a third of the slow rings.
                </li>
                <li>About one in four groups it showed was not a ring.</li>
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
