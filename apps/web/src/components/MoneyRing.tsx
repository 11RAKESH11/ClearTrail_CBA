import Box from '@mui/material/Box';
import { keyframes } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import type { ComponentProps } from 'react';
import { fallBehind, glass, withScroll } from './glass';
import { UiIcon } from './UiIcon';

/**
 * The first alert in the picture of the app, told in four stations. The places are percentages of
 * the ring's box, and all four lie exactly on the line. The delays say when a card appears: on a
 * wide screen just before the coin gets there, on a small one after some time to read.
 */
const STATIONS: {
  icon: ComponentProps<typeof UiIcon>['name'];
  colour: string;
  title: string;
  text: string;
  place: { left: string; top: string };
  delay: { wide: number; small: number };
}[] = [
  {
    icon: 'moneyOut',
    colour: '#6327e4',
    title: '₹5,50,000 leaves',
    text: 'at 10:05 am',
    place: { left: '10%', top: '20%' },
    delay: { wide: 0.1, small: 0.1 },
  },
  {
    icon: 'network',
    colour: '#3335de',
    title: 'Through two accounts',
    text: '₹5,30,000 is passed on',
    place: { left: '90%', top: '20%' },
    delay: { wide: 1.4, small: 1.3 },
  },
  {
    icon: 'moneyIn',
    colour: '#0158d6',
    title: '₹5,10,000 comes back',
    text: '2 hours 26 minutes later',
    place: { left: '90%', top: '80%' },
    delay: { wide: 1.9, small: 2.5 },
  },
  {
    icon: 'alerts',
    colour: '#c4281c',
    title: 'Circular flow found',
    text: 'Critical · 100 points',
    place: { left: '10%', top: '80%' },
    delay: { wide: 3.1, small: 3.7 },
  },
];

const wide = '@media (min-width:1040px)';
const moving = '@media (prefers-reduced-motion: no-preference)';

/** Where the first card is on the line, in percent of its length from the rightmost point. */
const FIRST_CARD = 56.7;
/** The coin goes almost all the way round and stops where it can still be seen, below that card. */
const WAY = 95;
const journey = '3.8s cubic-bezier(0.35, 0.35, 0.7, 1) 0.5s both';

const drawLine = keyframes`from { stroke-dasharray: 0 100; }`;
const travel = keyframes`
  from { offset-distance: ${FIRST_CARD}%; opacity: 0; }
  6% { opacity: 1; }
`;
const appear = keyframes`from { opacity: 0; scale: 0.8; }`;
const comeIn = `${appear} 420ms cubic-bezier(0.2, 0.9, 0.3, 1.2)`;
const raiseAlarm = keyframes`
  from { box-shadow: 0 0 0 0 rgba(196,40,28,0.45); }
  to { box-shadow: 0 0 0 18px rgba(196,40,28,0); }
`;
const comeCloser = keyframes`to { transform: scale(1.25); }`;
const fadeAway = keyframes`to { opacity: 0; }`;

/**
 * Money that leaves an account, goes through others and comes back. A coin draws the ring around
 * the headline. It plays once, within five seconds, because movement that never ends keeps people
 * from reading. On a small screen the cards form a pile instead, with the alert on top.
 */
export function MoneyRing() {
  const oval = { cx: '50%', cy: '50%', rx: '50%', ry: '50%' };
  return (
    <Box
      sx={[
        withScroll(fallBehind, '0px 460px', 'scroll(root)'),
        {
          pointerEvents: 'none',
          [wide]: {
            position: 'absolute',
            inset: '-36px 26px',
            maxWidth: 1248,
            mx: 'auto',
            // Fades part by part, because the browser cannot frost the cards in a box that fades.
            ...withScroll(comeCloser, '0px 460px', 'scroll(root)'),
          },
        },
      ]}
    >
      <Box
        aria-hidden
        sx={[
          { display: 'none', [wide]: { display: 'block', position: 'absolute', inset: 0 } },
          // Gone before the cards start to fade, or the line would be seen through their text.
          withScroll(fadeAway, '0px 180px', 'scroll(root)'),
        ]}
      >
        <svg width="100%" height="100%" fill="none" strokeLinecap="round" overflow="visible">
          <linearGradient id="ring" gradientUnits="userSpaceOnUse" x2="100%">
            <stop stopColor="#6327e4" />
            <stop offset="0.38" stopColor="#054add" />
            <stop offset="0.63" stopColor="#016dc0" />
            <stop offset="1" stopColor="#01a889" />
          </linearGradient>
          <ellipse {...oval} stroke="rgba(255,255,255,0.7)" strokeWidth="2" strokeDasharray="2 9" />
          <Box
            component="g"
            sx={{
              '& > *': {
                strokeDasharray: `${WAY} ${100 - WAY}`,
                strokeDashoffset: -FIRST_CARD,
                [moving]: { animation: `${drawLine} ${journey}` },
              },
            }}
          >
            <ellipse {...oval} pathLength="100" stroke="rgba(255,255,255,0.85)" strokeWidth="6" />
            <ellipse {...oval} pathLength="100" stroke="url(#ring)" strokeWidth="2.5" />
          </Box>
        </svg>
        <Box
          sx={{
            display: 'none',
            '@supports (offset-path: ellipse(50% 50% at 50% 50%))': { display: 'grid' },
            placeItems: 'center',
            position: 'absolute',
            width: 34,
            height: 34,
            offsetPath: 'ellipse(50% 50% at 50% 50%)',
            offsetDistance: `${FIRST_CARD + WAY}%`,
            offsetRotate: '0deg',
            border: '2px solid #fff',
            borderRadius: '50%',
            background: 'linear-gradient(145deg, #7a4bff, #4a1fd0)',
            boxShadow: '0 0 0 6px rgba(106,57,245,0.16), 0 8px 20px rgba(60,30,160,0.35)',
            color: '#fff',
            fontSize: '1.0625rem',
            fontWeight: 600,
            lineHeight: 1,
            [moving]: { animation: `${travel} ${journey}` },
          }}
        >
          ₹
        </Box>
      </Box>
      <Box
        component="ol"
        aria-label="Example of a circular flow"
        sx={{
          listStyle: 'none',
          display: 'grid',
          justifyContent: 'center',
          m: 0,
          mt: 6,
          p: 0,
          [wide]: { display: 'block', position: 'absolute', inset: 0, mt: 0 },
        }}
      >
        {STATIONS.map(({ icon, colour, title, text, place, delay }, index) => {
          const behind = STATIONS.length - 1 - index;
          return (
            <Box
              component="li"
              key={title}
              sx={{
                position: 'relative',
                ...glass,
                // In the pile the glass is thicker, so that the text of the card below stays hidden.
                background: 'rgba(255,255,255,0.93)',
                gridArea: '1 / 1',
                width: 264,
                translate: `0 ${-10 * behind}px`,
                scale: `${1 - 0.05 * behind}`,
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                p: 1.5,
                pr: 2.25,
                borderRadius: '18px',
                textAlign: 'left',
                whiteSpace: 'nowrap',
                [wide]: {
                  position: 'absolute',
                  ...place,
                  width: 'auto',
                  translate: '-50% -50%',
                  scale: 'none',
                  background: glass.background,
                },
                // Red goes out from the alert once the ring is closed.
                '&:last-of-type::after': {
                  content: '""',
                  position: 'absolute',
                  inset: 0,
                  borderRadius: 'inherit',
                  [moving]: { animation: `${raiseAlarm} 700ms ease-out 4.3s` },
                },
                [moving]: {
                  animation: `${comeIn} ${delay.small}s both`,
                  [wide]: {
                    animationDelay: `${delay.wide}s`,
                    '@supports (animation-timeline: view())': {
                      animation: `${comeIn} ${delay.wide}s both, ${fadeAway} linear both`,
                      animationTimeline: 'auto, scroll(root)',
                      animationRange: 'normal, 180px 360px',
                    },
                  },
                },
              }}
            >
              <Box
                aria-hidden
                sx={{
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                  width: 38,
                  height: 38,
                  borderRadius: '12px',
                  bgcolor: colour,
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.5)',
                  color: '#fff',
                }}
              >
                <UiIcon name={icon} sx={{ fontSize: 20 }} />
              </Box>
              <div>
                <Typography sx={{ fontWeight: 600, lineHeight: 1.35 }}>{title}</Typography>
                <Typography variant="body2" sx={{ lineHeight: 1.4 }}>
                  {text}
                </Typography>
              </div>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
