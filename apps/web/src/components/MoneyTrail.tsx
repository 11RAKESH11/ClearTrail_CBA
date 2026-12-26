import Box from '@mui/material/Box';
import { keyframes } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { digits } from '../theme';
import { fallBehind, glass, withScroll } from './glass';
import { UiIcon } from './UiIcon';

const VIOLET = '#6327e4';
const RED = '#c4281c';

/** The payments behind the first alert in the picture of the app. The money ends where it began. */
const STOPS: { name: string; colour: string; text: string; amount?: string }[] = [
  { name: 'Rohan Malhotra', colour: VIOLET, text: 'Sent at 10:05 am', amount: '₹5,50,000' },
  { name: 'Priya Deshmukh', colour: '#054add', text: 'Passed on at 11:18 am', amount: '₹5,30,000' },
  { name: 'Karan Oberoi', colour: '#016dc0', text: 'Sent back at 12:31 pm', amount: '₹5,10,000' },
  { name: 'Rohan Malhotra', colour: VIOLET, text: 'Back where it started' },
];

const moving = '@media (prefers-reduced-motion: no-preference)';

/** When the money reaches a stop. The alert comes after the last one. */
const HOP = 0.55;
const reached = (stop: number) => `${0.4 + stop * HOP}s`;

const growDown = keyframes`from { transform: scaleY(0); }`;
const lightUp = keyframes`from { background-color: #e6e8f0; color: #000; }`;
const comeIn = keyframes`from { opacity: 0; translate: -8px 0; }`;
const land = keyframes`from { opacity: 0; translate: 0 14px; }`;
const raiseAlarm = keyframes`
  from { box-shadow: 0 0 0 0 rgba(196,40,28,0.45); }
  to { box-shadow: 0 0 0 16px rgba(196,40,28,0); }
`;

const card = {
  px: { xs: 2, sm: 2.5 },
  borderRadius: '20px',
  background: 'rgba(255,255,255,0.93)',
  boxShadow: 'inset 0 0 0 1px #fff, 0 6px 18px rgba(20,45,60,0.08)',
} as const;
const mark = {
  display: 'grid',
  placeItems: 'center',
  flexShrink: 0,
  width: 40,
  height: 40,
  borderRadius: '12px',
  color: '#fff',
} as const;

/**
 * Follows one amount from person to person, down to the alert. The line is drawn once, within four
 * seconds, because movement that goes on longer keeps people from reading.
 */
export function MoneyTrail() {
  return (
    <Box
      component="figure"
      sx={[
        glass,
        { m: 0, p: 1, borderRadius: '28px', textAlign: 'left' },
        withScroll(fallBehind, 'exit 0% exit 100%'),
      ]}
    >
      {/* Above the alert, because the line runs out of this card and into that one. */}
      <Box sx={{ ...card, position: 'relative', zIndex: 1, py: 2 }}>
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            columnGap: 1.5,
            mb: 2,
            pb: 1.5,
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <Typography
            id="money-trail"
            sx={{ fontSize: '1.0625rem', fontWeight: 600, letterSpacing: '-0.01em' }}
          >
            Where ₹5,50,000 went
          </Typography>
          <Typography variant="body2">3 payments</Typography>
        </Box>
        <Box component="ol" aria-labelledby="money-trail" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {STOPS.map(({ name, colour, text, amount }, index) => {
            const next = STOPS[index + 1]?.colour ?? RED;
            const line = {
              content: '""',
              position: 'absolute',
              left: 18,
              top: 20,
              // The last piece ends just above the sign of the alert.
              bottom: amount ? 0 : -34,
              width: 4,
            } as const;
            return (
              <Box
                component="li"
                key={index}
                sx={{
                  position: 'relative',
                  display: 'flex',
                  gap: 1.75,
                  pb: amount ? 1.25 : 0,
                  '&::before': { ...line, display: amount ? 'block' : 'none', bgcolor: '#e6e8f0' },
                  '&::after': {
                    ...line,
                    background: `linear-gradient(${colour}, ${next})`,
                    transformOrigin: 'top',
                    [moving]: {
                      animation: `${growDown} ${HOP}s ease-in-out ${reached(index)} both`,
                    },
                  },
                }}
              >
                <Box
                  aria-hidden
                  sx={{
                    ...mark,
                    position: 'relative',
                    zIndex: 1,
                    bgcolor: colour,
                    boxShadow: '0 0 0 4px #fff',
                    fontSize: '0.875rem',
                    fontWeight: 600,
                    [moving]: { animation: `${lightUp} 300ms ${reached(index)} both` },
                  }}
                >
                  {name.replace(/(\w)\w* (\w)\w*/, '$1$2')}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600, lineHeight: '40px' }}>{name}</Typography>
                  <Box
                    sx={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      columnGap: 1.5,
                      [moving]: { animation: `${comeIn} 400ms ease-out ${reached(index)} both` },
                    }}
                  >
                    <Typography variant="body2">{text}</Typography>
                    {amount && (
                      <Typography sx={{ ...digits, fontWeight: 600 }}>{amount}</Typography>
                    )}
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>
      <Box
        component="figcaption"
        sx={{
          ...card,
          display: 'flex',
          gap: 1.75,
          mt: 1,
          py: 1.75,
          [moving]: { animation: `${land} 450ms ease-out ${reached(STOPS.length - 0.3)} both` },
        }}
      >
        <Box
          aria-hidden
          sx={{
            ...mark,
            bgcolor: RED,
            [moving]: { animation: `${raiseAlarm} 800ms ease-out ${reached(STOPS.length + 0.4)}` },
          }}
        >
          <UiIcon name="alerts" sx={{ fontSize: 21 }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
            <Typography sx={{ fontWeight: 600, lineHeight: 1.4 }}>Circular flow found</Typography>
            <Box
              component="span"
              sx={{
                alignSelf: 'start',
                px: 1,
                borderRadius: '8px',
                bgcolor: '#fdecea',
                color: '#a61b12',
                fontSize: '0.8125rem',
                fontWeight: 550,
                lineHeight: '22px',
              }}
            >
              Critical
            </Box>
          </Box>
          <Typography variant="body2">93% came back in 2 hours 26 minutes</Typography>
        </Box>
      </Box>
    </Box>
  );
}
