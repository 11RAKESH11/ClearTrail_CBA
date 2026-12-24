import { RULE_CATALOGUE, type RuleCode } from '@cleartrail/core';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { ComponentProps, ReactNode } from 'react';
import { Link as RouterLink } from 'react-router';
import alertsImage from '../assets/landing/alerts.webp';
import approvalsImage from '../assets/landing/approvals.webp';
import caseImage from '../assets/landing/case.webp';
import networkImage from '../assets/landing/network.webp';
import payeeNameImage from '../assets/landing/payee-name.webp';
import paymentReportImage from '../assets/landing/payment-report.webp';
import paymentWarningImage from '../assets/landing/payment-warning.webp';
import signInQuestionImage from '../assets/landing/sign-in-question.webp';
import { Brand } from '../components/Brand';
import { UiIcon } from '../components/UiIcon';

type IconName = ComponentProps<typeof UiIcon>['name'];

const LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#safer-banking', label: 'Safer banking' },
  { href: '#product', label: 'Product' },
  { href: '#detection', label: 'Detection' },
  { href: '#roles', label: 'Roles' },
];

const STEPS = [
  {
    title: 'A payment is made',
    text: 'A customer sends money, or a teller records a cash deposit or withdrawal.',
  },
  {
    title: 'Rules check it',
    text: 'Nine rules look at the amount, the timing and where the money goes.',
  },
  {
    title: 'An investigator reviews it',
    text: 'They follow the money, collect evidence and write down what they find.',
  },
  {
    title: 'A supervisor decides',
    text: 'Important actions wait for a second person, and every step is recorded.',
  },
];

const PROTECTIONS = [
  {
    title: 'Know who you are paying',
    text: 'For accounts at the same bank, the name is checked before a new payee is saved.',
    image: payeeNameImage,
    width: 884,
    height: 548,
    alt: 'Message that the name does not match the account, with the buttons Save anyway and Edit details',
  },
  {
    title: 'A warning before an unusual payment',
    text: 'It says what is unusual and asks about common scams. The customer decides.',
    image: paymentWarningImage,
    width: 916,
    height: 808,
    alt: 'Warning that a payment is far above what the customer sent before, with questions about common scams',
  },
  {
    title: 'Report a payment and lock the account',
    text: 'One form tells the bank and can stop more money from leaving. An investigator is alerted at once.',
    image: paymentReportImage,
    width: 916,
    height: 808,
    alt: 'Report form with the answer I did not make this payment and a ticked box to lock the account',
  },
  {
    title: 'A stolen password is not enough',
    text: 'Signing in can also need a code from the phone. The customer is told if somebody else tries.',
    image: signInQuestionImage,
    width: 884,
    height: 500,
    alt: 'Question whether the customer tried to sign in, with the buttons It was me and Change my password',
  },
];

const FEATURES = [
  {
    title: 'See where the money went',
    text: 'The network view draws the transfers between accounts. Here, money leaves one account, passes through two others and comes back.',
    image: networkImage,
    width: 1680,
    height: 792,
    alt: 'Network view of three accounts with transfers forming a circle',
  },
  {
    title: 'Keep the whole case together',
    text: 'Linked alerts, evidence, notes and account restrictions stay in one place, so anyone can pick up the case and understand it.',
    image: caseImage,
    width: 1680,
    height: 1224,
    alt: 'Case page showing a summary, a linked critical alert and pinned evidence',
  },
  {
    title: 'Check before it takes effect',
    text: 'Account freezes, closures and rule changes need approval from someone other than the person who asked.',
    image: approvalsImage,
    width: 1680,
    height: 1204,
    alt: 'Approval request comparing the current and proposed settings of a rule',
  },
];

const RULE_TEXT: Record<RuleCode, string> = {
  R01: 'One payment or cash movement above a set amount.',
  R02: 'Many transactions in a short time.',
  R03: 'Similar amounts repeated, as if split to stay under a limit.',
  R04: 'Money that arrives and quickly leaves again.',
  R05: 'A large movement after a long quiet period.',
  R06: 'Spending far from the customer’s usual pattern.',
  R07: 'More money coming in than the customer declared.',
  R08: 'One customer linked to many senders or receivers.',
  R09: 'Money that returns to the account it started from.',
};

const ROLES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'accounts', title: 'Customer', text: 'Opens accounts, sends money and gets statements.' },
  { icon: 'cash', title: 'Teller', text: 'Finds customers and records cash in and out.' },
  {
    icon: 'network',
    title: 'Investigator',
    text: 'Reviews alerts, traces money and builds cases.',
  },
  {
    icon: 'approvals',
    title: 'Supervisor',
    text: 'Approves or returns requests and checks the audit.',
  },
  {
    icon: 'rules',
    title: 'Admin',
    text: 'Manages staff, proposes rule changes and watches the system.',
  },
];

const TEAM = 'Rakesh Behera, Nidhi M and Vachan Umesh';

const listReset = { listStyle: 'none', m: 0, p: 0 } as const;

function Section({
  id,
  title,
  intro,
  tinted = false,
  children,
}: {
  id: string;
  title: string;
  intro: string;
  tinted?: boolean;
  children: ReactNode;
}) {
  return (
    <Box
      component="section"
      id={id}
      aria-labelledby={`${id}-title`}
      sx={{
        py: { xs: 7, md: 11 },
        bgcolor: tinted ? 'background.default' : 'background.paper',
        borderTop: 1,
        borderColor: 'divider',
      }}
    >
      <Container maxWidth="lg">
        <Typography
          id={`${id}-title`}
          variant="h2"
          sx={{
            fontSize: { xs: '1.625rem', md: '2.125rem' },
            letterSpacing: '-0.03em',
            lineHeight: 1.2,
          }}
        >
          {title}
        </Typography>
        <Typography
          sx={{ mt: 1.25, mb: { xs: 4, md: 6 }, fontSize: '1.0625rem', maxWidth: '58ch' }}
        >
          {intro}
        </Typography>
        {children}
      </Container>
    </Box>
  );
}

function Screenshot({
  priority = false,
  width,
  height,
  ...image
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  priority?: boolean;
}) {
  return (
    <Box
      component="img"
      {...image}
      loading={priority ? 'eager' : 'lazy'}
      sx={{
        display: 'block',
        width: '100%',
        // Keeps the place free until the picture is there, so that the page does not jump.
        aspectRatio: `auto ${width} / ${height}`,
        border: '1px solid #dfe3ea',
        borderRadius: '12px',
        boxShadow: '0 16px 40px rgba(16,24,40,0.08)',
      }}
    />
  );
}

/** The public page at "/" for visitors who are not signed in. */
export function LandingPage() {
  return (
    <Box sx={{ bgcolor: 'background.paper' }}>
      <Box
        component="header"
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 'appBar',
          bgcolor: 'background.paper',
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Container
          maxWidth="lg"
          sx={{ display: 'flex', alignItems: 'center', gap: 4, minHeight: 64 }}
        >
          <Brand />
          <Box
            component="nav"
            aria-label="Page sections"
            sx={{ display: { xs: 'none', md: 'flex' }, gap: 3.5, ml: 'auto' }}
          >
            {LINKS.map(({ href, label }) => (
              <Link key={href} href={href} variant="body2" color="text.primary">
                {label}
              </Link>
            ))}
          </Box>
          <Button
            component={RouterLink}
            to="/sign-in"
            variant="contained"
            sx={{ ml: { xs: 'auto', md: 0 } }}
          >
            Sign in
          </Button>
        </Container>
      </Box>

      <main>
        <Container maxWidth="lg" sx={{ pt: { xs: 7, md: 11 }, pb: { xs: 7, md: 11 } }}>
          <Box sx={{ maxWidth: 720, mx: 'auto', textAlign: 'center' }}>
            <Typography
              variant="h1"
              sx={{
                fontSize: 'clamp(2.25rem, 1.5rem + 3.2vw, 3.75rem)',
                letterSpacing: '-0.04em',
                lineHeight: 1.08,
                textWrap: 'balance',
              }}
            >
              Follow the money. Find the risk.
            </Typography>
            <Typography
              sx={{
                mt: 2.5,
                mx: 'auto',
                maxWidth: '52ch',
                fontSize: { xs: '1.0625rem', md: '1.1875rem' },
                textWrap: 'balance',
              }}
            >
              ClearTrail brings everyday banking and{' '}
              <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                anti-money-laundering
              </Box>{' '}
              investigation into one system.
            </Typography>
            <Box
              sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 1.5, mt: 4 }}
            >
              <Button component={RouterLink} to="/sign-in" variant="contained" size="large">
                Sign in
              </Button>
              <Button href="#how-it-works" variant="outlined" size="large">
                See how it works
              </Button>
            </Box>
          </Box>
          <Box sx={{ mt: { xs: 6, md: 8 } }}>
            <Screenshot
              src={alertsImage}
              width={2400}
              height={1520}
              alt="Alert queue listing customers with their risk level, score and status"
              priority
            />
          </Box>
        </Container>

        <Section
          id="how-it-works"
          title="How it works"
          intro="From a payment to a decision, in four steps."
          tinted
        >
          <Box
            component="ol"
            sx={{
              ...listReset,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' },
              gap: { xs: 3.5, md: 4 },
            }}
          >
            {STEPS.map(({ title, text }, index) => (
              <Box component="li" key={title}>
                <Box
                  aria-hidden
                  sx={{
                    width: 32,
                    height: 32,
                    display: 'grid',
                    placeItems: 'center',
                    borderRadius: '8px',
                    bgcolor: 'primary.main',
                    color: '#fff',
                    fontWeight: 600,
                    mb: 2,
                  }}
                >
                  {index + 1}
                </Box>
                <Typography variant="h3" sx={{ fontSize: '1.0625rem', mb: 0.75 }}>
                  {title}
                </Typography>
                <Typography>{text}</Typography>
              </Box>
            ))}
          </Box>
        </Section>

        <Section
          id="safer-banking"
          title="Safer everyday banking"
          intro="What a customer sees before, during and after a payment."
        >
          <Box
            component="ul"
            sx={{
              ...listReset,
              display: 'grid',
              gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
              columnGap: { xs: 3, md: 4 },
              rowGap: { xs: 5, md: 7 },
            }}
          >
            {PROTECTIONS.map(({ title, text, image, ...size }) => (
              <Box component="li" key={title}>
                {/* A short picture stands in the middle. A long one runs out at the bottom. */}
                <Box
                  sx={{
                    aspectRatio: { xs: '5 / 4', md: '4 / 3' },
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    p: { xs: '6%', md: '9.5% 11%' },
                    bgcolor: '#eef2ff',
                    borderRadius: '12px',
                  }}
                >
                  <Box sx={{ my: 'auto' }}>
                    <Screenshot src={image} {...size} />
                  </Box>
                </Box>
                <Typography
                  variant="h3"
                  sx={{ fontSize: '1.25rem', letterSpacing: '-0.02em', mt: 2.5, mb: 0.75 }}
                >
                  {title}
                </Typography>
                <Typography sx={{ maxWidth: '52ch', textWrap: 'pretty' }}>{text}</Typography>
              </Box>
            ))}
          </Box>
        </Section>

        <Section
          id="product"
          title="Built for real investigation work"
          intro="These are screens from the working system, using demonstration data."
        >
          <Box sx={{ display: 'grid', gap: { xs: 7, md: 11 } }}>
            {FEATURES.map(({ title, text, image, ...size }, index) => (
              <Box
                key={title}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(12, minmax(0, 1fr))' },
                  alignItems: 'center',
                  gap: { xs: 3, md: 4 },
                }}
              >
                <Box
                  sx={{
                    gridColumn: { md: index % 2 ? '9 / span 4' : '1 / span 4' },
                    gridRow: { md: 1 },
                  }}
                >
                  <Typography
                    variant="h3"
                    sx={{ fontSize: '1.375rem', letterSpacing: '-0.02em', mb: 1.25 }}
                  >
                    {title}
                  </Typography>
                  <Typography sx={{ maxWidth: '52ch' }}>{text}</Typography>
                </Box>
                <Box
                  sx={{
                    gridColumn: { md: index % 2 ? '1 / span 8' : '5 / span 8' },
                    gridRow: { md: 1 },
                  }}
                >
                  <Screenshot src={image} {...size} />
                </Box>
              </Box>
            ))}
          </Box>
        </Section>

        <Section
          id="detection"
          title="What it detects"
          intro="Every alert names the rules behind it, so nobody has to guess why it was raised."
          tinted
        >
          <Box
            component="ul"
            sx={{
              ...listReset,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' },
              columnGap: 4,
            }}
          >
            {RULE_CATALOGUE.map(({ code, name }) => (
              <Box
                component="li"
                key={code}
                sx={{ borderTop: '1px solid #d0d5dd', pt: 2, pb: 3.5 }}
              >
                <Typography variant="h3" sx={{ fontSize: '1.0625rem', mb: 0.5 }}>
                  {name}
                </Typography>
                <Typography>{RULE_TEXT[code]}</Typography>
              </Box>
            ))}
          </Box>
        </Section>

        <Section
          id="roles"
          title="Who uses it"
          intro="Five roles. Each person sees only the pages their job needs."
        >
          <Box
            component="ul"
            sx={{
              ...listReset,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(5, 1fr)' },
              gap: { xs: 3.5, md: 3 },
            }}
          >
            {ROLES.map(({ icon, title, text }) => (
              <Box component="li" key={title}>
                <UiIcon name={icon} aria-hidden sx={{ color: 'primary.main', mb: 1.25 }} />
                <Typography variant="h3" sx={{ fontSize: '1.0625rem', mb: 0.5 }}>
                  {title}
                </Typography>
                <Typography>{text}</Typography>
              </Box>
            ))}
          </Box>
        </Section>
      </main>

      <Box
        component="footer"
        sx={{ borderTop: 1, borderColor: 'divider', bgcolor: 'background.default', py: 4 }}
      >
        <Container
          maxWidth="lg"
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', md: 'row' },
            alignItems: { md: 'center' },
            justifyContent: 'space-between',
            gap: 2,
          }}
        >
          <Brand />
          <Box sx={{ textAlign: { md: 'right' } }}>
            <Typography variant="body2">Built by {TEAM}</Typography>
            <Typography variant="body2">Final-year project using synthetic data</Typography>
          </Box>
        </Container>
      </Box>
    </Box>
  );
}
