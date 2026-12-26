import { RULE_CATALOGUE, type RuleCode } from '@cleartrail/core';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import GlobalStyles from '@mui/material/GlobalStyles';
import Link from '@mui/material/Link';
import { keyframes } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router';
import alertReasonsImage from '../assets/landing/alert-reasons.webp';
import alertsPhoneImage from '../assets/landing/alerts-phone.webp';
import alertsImage from '../assets/landing/alerts.webp';
import approvalsImage from '../assets/landing/approvals.webp';
import caseImage from '../assets/landing/case.webp';
import landscapePhoneImage from '../assets/landing/landscape-phone.webp';
import landscapeImage from '../assets/landing/landscape.webp';
import latestAlertsImage from '../assets/landing/latest-alerts.webp';
import mlScoreImage from '../assets/landing/ml-score.webp';
import networkImage from '../assets/landing/network.webp';
import payeeNameImage from '../assets/landing/payee-name.webp';
import paymentReportImage from '../assets/landing/payment-report.webp';
import paymentWarningImage from '../assets/landing/payment-warning.webp';
import ringImage from '../assets/landing/ring.webp';
import signInQuestionImage from '../assets/landing/sign-in-question.webp';
import { Brand, BrandLink } from '../components/Brand';
import {
  clearGlass,
  colouredGlass,
  fallBehind,
  focusRing,
  glass,
  LOGO_COLOURS,
  riseUp,
  withScroll,
} from '../components/glass';
import { MoneyTrail } from '../components/MoneyTrail';
import { ProductTour, type Feature } from '../components/ProductTour';
import { PicturePanel, Screenshot } from '../components/Screenshot';
import { UiIcon } from '../components/UiIcon';
import { CONFIRMATION, RING_TEST } from '../modelResults';

type IconName = ComponentProps<typeof UiIcon>['name'];

const LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#safer-banking', label: 'Safer banking' },
  { href: '#detection', label: 'Detection' },
  { href: '#investigation', label: 'Investigation' },
  { href: '#roles', label: 'Roles' },
];

/** The drop is how far a step stands below the highest point of the trail, on a wide screen. */
const STEPS: { title: string; text: string; drop: number; colour: string }[] = [
  {
    title: 'A payment is made',
    text: 'A customer sends money, or a teller records a cash deposit or withdrawal.',
    drop: 36,
    colour: '#6327e4',
  },
  {
    title: 'Rules check it',
    text: 'Nine rules look at the amount, the timing and where the money goes.',
    drop: 4,
    colour: '#3335de',
  },
  {
    title: 'An investigator reviews it',
    text: 'They follow the money, collect evidence and write down what they find.',
    drop: 30,
    colour: '#0158d6',
  },
  {
    title: 'A supervisor decides',
    text: 'Important actions wait for a second person, and every step is recorded.',
    drop: 0,
    colour: '#017a98',
  },
];

const ALERTS_ALT = 'Alert queue listing customers with their risk level, score and status';

const PROTECTIONS: Feature[] = [
  {
    title: 'Know who you are paying',
    text: 'For accounts at the same bank, the name is checked before a new payee is saved.',
    picture: {
      src: payeeNameImage,
      width: 884,
      height: 554,
      alt: 'Message that the name does not match the account, with the buttons Save anyway and Edit details',
    },
  },
  {
    title: 'A warning before an unusual payment',
    text: 'It says what is unusual and asks about common scams. The customer decides.',
    picture: {
      src: paymentWarningImage,
      width: 916,
      height: 808,
      alt: 'Warning that a payment is far above what the customer sent before, with questions about common scams',
    },
  },
  {
    title: 'Report a payment and lock the account',
    text: 'One form tells the bank and can stop more money from leaving. An investigator is alerted at once.',
    picture: {
      src: paymentReportImage,
      width: 916,
      height: 808,
      alt: 'Report form with the answer I did not make this payment and a ticked box to lock the account',
    },
  },
  {
    title: 'A stolen password is not enough',
    text: 'Signing in can also need a code from the phone. The customer is told if somebody else tries.',
    picture: {
      src: signInQuestionImage,
      width: 884,
      height: 508,
      alt: 'Question whether the customer tried to sign in, with the buttons It was me and Change my password',
    },
  },
];

const EXPLANATIONS: Feature[] = [
  {
    title: 'Every alert explains itself',
    text: 'The amounts, the times and the payments behind it are written out in plain words.',
    picture: {
      src: alertReasonsImage,
      width: 936,
      height: 1086,
      alt: 'Explanation of an alert: money left one account, passed through two others and came back',
    },
  },
  {
    title: 'A second look at unusual days',
    text: 'A model compares each customer day with what is usual and names what stood out. It only advises.',
    picture: {
      src: mlScoreImage,
      width: 876,
      height: 884,
      alt: 'ML score of 99.9 with the three facts that raised it most',
    },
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

const TOUR: Feature[] = [
  {
    title: 'New alerts arrive by themselves',
    text: 'The bell shows a new alert within seconds, and the alert queue updates itself.',
    picture: {
      src: latestAlertsImage,
      width: 780,
      height: 1088,
      alt: 'List of the latest alerts, with a brand new one at the top',
    },
  },
  {
    title: 'See where the money went',
    text: 'The network view draws the payments between accounts. Here, eleven people pay into one account on the same day.',
    picture: {
      src: networkImage,
      width: 1424,
      height: 1240,
      alt: 'Network view with arrows from many accounts to a single one',
    },
  },
  {
    title: 'Find people who work together',
    text: 'The ring finder follows money that is passed on from person to person, even to somebody who has no alert yet.',
    picture: {
      src: ringImage,
      width: 1424,
      height: 1260,
      alt: 'Possible ring of three customers who passed money around in a circle',
    },
  },
  {
    title: 'Keep the whole case together',
    text: 'Linked alerts, evidence, notes and account restrictions stay in one place, so anyone can pick up the case and understand it.',
    picture: {
      src: caseImage,
      width: 1424,
      height: 1260,
      alt: 'Case page showing a summary, a linked critical alert and pinned evidence',
    },
  },
  {
    title: 'Check before it takes effect',
    text: 'Account freezes, closures and rule changes need approval from someone other than the person who asked.',
    picture: {
      src: approvalsImage,
      width: 1424,
      height: 1268,
      alt: 'Approval request comparing the current and proposed settings of a rule',
    },
  },
];

const percent = (share: number) => Math.round(share * 100);
const RESULTS = [
  {
    value: RING_TEST.methods.finder.found,
    unit: ` of ${RING_TEST.rings}`,
    text: 'hidden fraud rings were found by the ring finder.',
  },
  {
    value: percent(CONFIRMATION.precision.isolationForest),
    unit: '%',
    text: `of the 20 customers with the highest ML score were suspicious. With the rules alone it was ${percent(CONFIRMATION.precision.rules)}%.`,
  },
  {
    value: percent(CONFIRMATION.unseen.isolationForest),
    unit: '%',
    text: 'of suspicious customers reached the top 20, although the model had never seen their pattern.',
  },
];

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

const TEAM = ['Rakesh Behera', 'Nidhi M', 'Vachan Umesh'];

/** On very wide screens the landscape grows too, so that its hills stay below the text. */
const LANDSCAPE_HEIGHT = { xs: '760px', sm: 'max(clamp(860px, 62vw, 1000px), 47vw)' };

/** Everything reaches almost to the edges of the window. Only a very wide window keeps more room. */
const pageWidth = { maxWidth: 1760, px: { xs: 1.5, sm: 3 } } as const;

const listReset = { listStyle: 'none', m: 0, p: 0 } as const;
/** In two columns, a tile that is left over at the end takes the whole row. */
const fillLastRow = {
  '&:last-of-type:nth-of-type(odd)': { gridColumn: { sm: '1 / -1', md: 'auto' } },
} as const;
const bigTitle = {
  fontSize: { xs: '1.75rem', md: '2.5rem' },
  letterSpacing: '-0.025em',
  lineHeight: 1.15,
  textWrap: 'balance',
} as const;

const intoTheValley = keyframes`to { transform: scale(1.4); }`;
const goAhead = keyframes`to { transform: none; }`;
const standUp = keyframes`
  from { transform: perspective(1400px) rotateX(18deg) scale(0.92); animation-timing-function: ease-out; }
`;
const drawAcross = keyframes`
  from { clip-path: inset(0 100% 0 0); }
  to { clip-path: inset(0); }
`;
const drawDown = keyframes`from { transform: scaleY(0); }`;
const light = keyframes`from { opacity: 0; transform: scale(0.3); }`;

/** Tiles in one row come one after the other. */
const inTurn = (index: number, columns: number) => {
  const late = (index % columns) * (45 / columns);
  return withScroll(riseUp, `entry ${late}% entry ${late + 55}%`);
};

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    // The links of the menu lead to the outer element, because the glass inside it still moves.
    <Container
      component="section"
      id={id}
      aria-labelledby={`${id}-title`}
      maxWidth={false}
      sx={{
        ...pageWidth,
        py: { xs: 2.5, md: 6 },
        scrollMarginTop: { xs: '-10px', md: '-28px' },
      }}
    >
      <Box
        sx={[
          glass,
          {
            px: { xs: 2, sm: 4, md: 7 },
            py: { xs: 4.5, md: 8 },
            borderRadius: { xs: '26px', md: '36px' },
          },
          withScroll(riseUp, 'entry 0% entry 45%'),
        ]}
      >
        <Typography id={`${id}-title`} variant="h2" sx={bigTitle}>
          {title}
        </Typography>
        <Typography
          sx={{
            mt: 1.5,
            mb: { xs: 4, md: 6 },
            maxWidth: '58ch',
            fontSize: { xs: '1.0625rem', md: '1.125rem' },
            textWrap: 'pretty',
          }}
        >
          {intro}
        </Typography>
        {children}
      </Box>
    </Container>
  );
}

/** Four steps on a trail that is drawn while the visitor scrolls past it. */
function Steps() {
  return (
    <Box sx={{ position: 'relative', viewTimeline: '--trail' }}>
      <Box
        aria-hidden
        sx={[
          {
            display: { xs: 'none', md: 'block' },
            position: 'absolute',
            width: '100%',
            height: 72,
          },
          withScroll(drawAcross, 'cover 18% cover 50%', '--trail'),
        ]}
      >
        <svg viewBox="0 0 1000 72" preserveAspectRatio="none" width="100%" height="100%">
          <linearGradient id="trail" gradientUnits="userSpaceOnUse" x2="785">
            <stop stopColor="#6327e4" />
            <stop offset="0.5" stopColor="#054add" />
            <stop offset="1" stopColor="#017a98" />
          </linearGradient>
          <path
            d="M14 52C142 52 142 20 271 20S400 46 528 46 656 16 785 16"
            fill="none"
            stroke="url(#trail)"
            strokeWidth="4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </Box>
      <Box
        component="ol"
        sx={{
          ...listReset,
          position: 'relative',
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(4, minmax(0, 1fr))' },
          columnGap: '2.8%',
        }}
      >
        {STEPS.map(({ title, text, drop, colour }, index) => (
          <Box
            component="li"
            key={title}
            sx={{
              position: 'relative',
              pl: { xs: 7, md: 0 },
              pb: { xs: 4, md: 0 },
              // On a phone the trail runs down from one step to the next.
              '&:not(:last-of-type)::before': {
                content: '""',
                display: { md: 'none' },
                position: 'absolute',
                left: 14,
                top: 0,
                bottom: 0,
                width: 4,
                background: `linear-gradient(${colour}, ${STEPS[index + 1]?.colour ?? colour})`,
                transformOrigin: 'top',
                ...withScroll(drawDown, 'entry 60% cover 50%'),
              },
            }}
          >
            <Box
              aria-hidden
              sx={[
                {
                  position: { xs: 'absolute', md: 'static' },
                  left: 0,
                  top: 0,
                  width: 32,
                  height: 32,
                  mt: { md: `${drop}px` },
                  mb: { md: `${60 - drop}px` },
                  display: 'grid',
                  placeItems: 'center',
                  borderRadius: '50%',
                  bgcolor: colour,
                  color: '#fff',
                  fontWeight: 600,
                  boxShadow: '0 0 0 5px rgba(255,255,255,0.75), 0 6px 16px rgba(20,45,60,0.25)',
                },
                {
                  // The point lights up when the trail reaches it.
                  '@media (min-width:900px)': withScroll(
                    light,
                    `cover ${17 + index * 8}% cover ${23 + index * 8}%`,
                    '--trail',
                  ),
                },
              ]}
            >
              {index + 1}
            </Box>
            <Typography variant="h3" sx={{ fontSize: '1.125rem', letterSpacing: '-0.01em' }}>
              {title}
            </Typography>
            <Typography sx={{ mt: 0.75 }}>{text}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** Features side by side, each on a glass tile with its picture above it. */
function FeatureCards({ features }: { features: Feature[] }) {
  return (
    <Box
      component="ul"
      sx={{
        ...listReset,
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
        gap: { xs: 2, md: 3 },
      }}
    >
      {features.map(({ title, text, picture }, index) => (
        <Box
          component="li"
          key={title}
          sx={[{ ...clearGlass, p: 1.25, borderRadius: '26px' }, inTurn(index, 2)]}
        >
          <PicturePanel {...picture} />
          <Box sx={{ px: { xs: 1.25, md: 2 }, pt: 2.25, pb: 2 }}>
            <Typography
              variant="h3"
              sx={{ fontSize: '1.25rem', letterSpacing: '-0.01em', mb: 0.75 }}
            >
              {title}
            </Typography>
            <Typography sx={{ maxWidth: '52ch', textWrap: 'pretty' }}>{text}</Typography>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** Counts up to a number once it is in view. Until it comes near, the page holds the real number. */
function CountUp({ to }: { to: number }) {
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const shown = element.current;
    if (!shown || !('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    // Goes to zero while it is still out of sight, so that nobody sees the number fall back.
    const near = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) shown.textContent = '0';
      },
      { rootMargin: '50% 0px' },
    );
    const inView = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        near.disconnect();
        inView.disconnect();
        let start = 0;
        const count = (now: number) => {
          start ||= now;
          const done = Math.min((now - start) / 1400, 1);
          shown.textContent = String(Math.round(to * (1 - (1 - done) ** 3)));
          if (done < 1) frame = requestAnimationFrame(count);
        };
        frame = requestAnimationFrame(count);
      },
      { threshold: 0.8 },
    );
    near.observe(shown);
    inView.observe(shown);
    return () => {
      near.disconnect();
      inView.disconnect();
      cancelAnimationFrame(frame);
      shown.textContent = String(to);
    };
  }, [to]);
  return <span ref={element}>{to}</span>;
}

/** The public page at "/" for visitors who are not signed in. */
export function LandingPage() {
  // A click on the logo counts up. The trail then gets a new key, so it is built and drawn again.
  const [showing, setShowing] = useState(0);
  return (
    <Box
      sx={{
        position: 'relative',
        isolation: 'isolate',
        // Not "hidden": the header must stick to the window, and the movements follow its scrolling.
        overflowX: 'clip',
        '--landscape-height': LANDSCAPE_HEIGHT,
      }}
    >
      <GlobalStyles
        styles={{
          '@media (prefers-reduced-motion: no-preference)': { html: { scrollBehavior: 'smooth' } },
        }}
      />
      {/* The landscape stays behind the whole page. While the visitor scrolls, it slowly comes
          closer, towards the far end of the trail. */}
      <Box
        sx={[
          {
            position: 'fixed',
            // Starts just above the window. Otherwise a sharp screen can show a thin line there.
            inset: '-2px 0 auto',
            zIndex: -1,
            height: 'calc(max(100lvh, var(--landscape-height)) + 2px)',
            backgroundImage: {
              xs: `url(${landscapePhoneImage})`,
              sm: `url(${landscapeImage})`,
            },
            backgroundRepeat: 'no-repeat',
            backgroundSize: 'cover',
            backgroundPosition: 'bottom',
            transformOrigin: '49% 66%',
          },
          withScroll(intoTheValley, 'normal', 'scroll(root)'),
        ]}
      />

      <Container
        component="header"
        maxWidth={false}
        sx={{
          ...pageWidth,
          position: 'sticky',
          top: { xs: 8, md: 12 },
          zIndex: 'appBar',
          mt: { xs: 1, md: 1.5 },
        }}
      >
        <Box
          sx={{
            ...glass,
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            minHeight: 62,
            pl: { xs: 2, md: 3 },
            pr: 1.25,
            borderRadius: '20px',
          }}
        >
          <BrandLink
            onClick={() => {
              window.scrollTo({ top: 0 });
              setShowing((n) => n + 1);
            }}
          />
          <Box
            component="nav"
            aria-label="Page sections"
            sx={{ display: { xs: 'none', md: 'flex' }, gap: 3.5, ml: 'auto' }}
          >
            {LINKS.map(({ href, label }) => (
              <Link key={href} href={href} variant="body2" color="text.primary" fontWeight={500}>
                {label}
              </Link>
            ))}
          </Box>
          <Button
            component={RouterLink}
            to="/sign-in"
            variant="contained"
            sx={{
              ...colouredGlass,
              flexShrink: 0,
              ml: { xs: 'auto', md: 0 },
              borderRadius: '12px',
            }}
          >
            Sign in
          </Button>
          {/* How far down the page the visitor is. */}
          <Box
            sx={[
              {
                position: 'absolute',
                inset: 'auto 20px 0',
                height: 3,
                borderRadius: '3px',
                background: LOGO_COLOURS,
                transformOrigin: 'left',
                transform: 'scaleX(0)',
              },
              withScroll(goAhead, 'normal', 'scroll(root)'),
            ]}
          />
        </Box>
      </Container>

      <Box component="main">
        <Container
          maxWidth={false}
          sx={{
            ...pageWidth,
            // Leaves the valley free, so that the trail can be seen above the picture of the app.
            minHeight: {
              xs: 'calc(min(100svh, var(--landscape-height)) - 130px)',
              sm: 'calc(min(100svh, var(--landscape-height) * 1.2) - 130px)',
              md: 'calc(min(100svh, var(--landscape-height)) - 130px)',
            },
            pt: { xs: 4, md: 'clamp(44px, 7vh, 80px)' },
            pb: 4,
          }}
        >
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: 'minmax(0, 560px)',
                md: 'minmax(0, 1fr) minmax(0, clamp(366px, 40vw, 560px))',
              },
              justifyContent: 'center',
              alignItems: 'start',
              gap: 5,
            }}
          >
            <Box
              sx={[
                // On a wide screen the text begins below the logo.
                { pl: { md: 3 }, pt: { md: 3 }, textAlign: { xs: 'center', md: 'left' } },
                withScroll(fallBehind, '0px 460px', 'scroll(root)'),
              ]}
            >
              <Typography
                variant="h1"
                sx={{
                  fontSize: {
                    xs: 'clamp(1.875rem, 10.2vw, 3.25rem)',
                    md: 'clamp(3.25rem, 5.8vw, 5.75rem)',
                  },
                  letterSpacing: '-0.03em',
                  lineHeight: 1.04,
                }}
              >
                Follow the money. <br />
                Find the risk.
              </Typography>
              <Typography
                sx={{
                  mt: 2.5,
                  maxWidth: { md: '28em' },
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
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: { xs: 'center', md: 'start' },
                  gap: 1.5,
                  mt: 3.5,
                }}
              >
                <Button
                  component={RouterLink}
                  to="/sign-in"
                  variant="contained"
                  size="large"
                  sx={{ ...colouredGlass, borderRadius: '14px' }}
                >
                  Sign in
                </Button>
                <Button
                  href="#how-it-works"
                  variant="outlined"
                  size="large"
                  sx={{
                    ...glass,
                    ...focusRing,
                    borderRadius: '14px',
                    '&:hover': { bgcolor: '#fff' },
                  }}
                >
                  See how it works
                </Button>
              </Box>
            </Box>
            <MoneyTrail key={showing} />
          </Box>
        </Container>
        <Container maxWidth={false} sx={{ ...pageWidth, pb: { xs: 3, md: 8 } }}>
          <Box
            sx={[
              {
                ...glass,
                p: { xs: 1.5, md: 2 },
                borderRadius: { xs: '24px', md: '32px' },
                transformOrigin: '50% 0',
              },
              withScroll(standUp, 'entry 0% entry 80%'),
            ]}
          >
            <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
              <Screenshot src={alertsImage} width={2400} height={1438} alt={ALERTS_ALT} />
            </Box>
            <Box sx={{ display: { sm: 'none' } }}>
              <Screenshot src={alertsPhoneImage} width={1424} height={1696} alt={ALERTS_ALT} />
            </Box>
          </Box>
        </Container>

        <Section
          id="how-it-works"
          title="How it works"
          intro="From a payment to a decision, in four steps."
        >
          <Steps />
        </Section>

        <Section
          id="safer-banking"
          title="Safer everyday banking"
          intro="What a customer sees before, during and after a payment."
        >
          <FeatureCards features={PROTECTIONS} />
        </Section>

        <Section
          id="detection"
          title="It finds the risk and says why"
          intro="Nine rules check every payment and cash movement. Each alert names the rules behind it, so nobody has to guess why it was raised."
        >
          <FeatureCards features={EXPLANATIONS} />
          <Box
            component="ul"
            aria-label="The nine rules"
            sx={{
              ...listReset,
              mt: { xs: 2, md: 3 },
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' },
              gap: { xs: 1.5, md: 2 },
            }}
          >
            {RULE_CATALOGUE.map(({ code, name }, index) => (
              <Box
                component="li"
                key={code}
                sx={[
                  { ...clearGlass, ...fillLastRow, p: 2.5, borderRadius: '20px' },
                  inTurn(index, 3),
                ]}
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
          id="investigation"
          title="Built for real investigation work"
          intro="These are screens from the working system."
        >
          <ProductTour features={TOUR} />
        </Section>

        <Section
          id="results"
          title="Tested before it was used"
          intro="The pass mark was written down before each test, and the test banks were new to the system. All of them were simulated."
        >
          <Box
            component="ul"
            sx={{
              ...listReset,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' },
              gap: { xs: 1.5, md: 2 },
            }}
          >
            {RESULTS.map(({ value, unit, text }, index) => (
              <Box
                component="li"
                key={text}
                sx={[
                  { ...clearGlass, p: { xs: 2.5, md: 3.5 }, borderRadius: '24px' },
                  inTurn(index, 3),
                ]}
              >
                <Typography
                  sx={{
                    fontSize: { xs: '2.5rem', md: '3.25rem' },
                    fontWeight: 600,
                    letterSpacing: '-0.03em',
                    lineHeight: 1.1,
                  }}
                >
                  <CountUp to={value} />
                  {unit}
                </Typography>
                <Typography sx={{ mt: 1.5, maxWidth: '38ch', textWrap: 'pretty' }}>
                  {text}
                </Typography>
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
              gap: { xs: 1.5, md: 2 },
            }}
          >
            {ROLES.map(({ icon, title, text }, index) => (
              <Box
                component="li"
                key={title}
                sx={[
                  { ...clearGlass, ...fillLastRow, p: 2.25, borderRadius: '20px' },
                  inTurn(index, 5),
                ]}
              >
                <Box
                  aria-hidden
                  sx={{
                    ...clearGlass,
                    width: 44,
                    height: 44,
                    mb: 2,
                    display: 'grid',
                    placeItems: 'center',
                    borderRadius: '14px',
                    color: 'primary.main',
                  }}
                >
                  <UiIcon name={icon} />
                </Box>
                <Typography variant="h3" sx={{ fontSize: '1.0625rem', mb: 0.5 }}>
                  {title}
                </Typography>
                <Typography>{text}</Typography>
              </Box>
            ))}
          </Box>
        </Section>

        {/* The last look at the landscape, with room around it. */}
        <Container
          maxWidth={false}
          sx={{ ...pageWidth, py: { xs: '16vh', md: '24vh' }, textAlign: 'center' }}
        >
          <Box
            component="section"
            aria-labelledby="closing-title"
            sx={[
              { ...glass, px: 3, py: { xs: 5, md: 7 }, borderRadius: { xs: '26px', md: '36px' } },
              withScroll(riseUp, 'entry 0% entry 100%'),
            ]}
          >
            <Typography id="closing-title" variant="h2" sx={bigTitle}>
              Every payment leaves a trail.
            </Typography>
            <Button
              component={RouterLink}
              to="/sign-in"
              variant="contained"
              size="large"
              sx={{ ...colouredGlass, mt: 3, borderRadius: '14px' }}
            >
              Sign in
            </Button>
          </Box>
        </Container>
      </Box>

      <Container maxWidth={false} sx={{ ...pageWidth, pb: { xs: 1.5, md: 3 } }}>
        <Box
          component="footer"
          sx={{
            ...glass,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr 1fr', md: '2fr 1fr 1fr' },
            gap: 4,
            px: { xs: 2.5, sm: 4, md: 7 },
            py: { xs: 4, md: 6 },
            borderRadius: { xs: '26px', md: '36px' },
          }}
        >
          <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' } }}>
            <Brand />
          </Box>
          <nav aria-label="Footer">
            <Typography variant="h3" component="h2" sx={{ mb: 1 }}>
              On this page
            </Typography>
            <Box component="ul" sx={{ ...listReset, display: 'grid', gap: 0.75 }}>
              {LINKS.map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} variant="body2" color="text.primary">
                    {label}
                  </Link>
                </li>
              ))}
            </Box>
          </nav>
          <div>
            <Typography variant="h3" component="h2" sx={{ mb: 1 }}>
              Built by
            </Typography>
            <Box component="ul" sx={{ ...listReset, display: 'grid', gap: 0.75 }}>
              {TEAM.map((name) => (
                <Typography key={name} component="li" variant="body2">
                  {name}
                </Typography>
              ))}
            </Box>
          </div>
        </Box>
      </Container>
    </Box>
  );
}
