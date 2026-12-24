import { keyframes } from '@mui/material/styles';

const blur = 'blur(22px) saturate(170%)';

/** Frosted glass. What lies behind it shines through, but so softly that text stays easy to read. */
export const glass = {
  background:
    'linear-gradient(135deg, rgba(255,255,255,0.66), rgba(255,255,255,0.36) 45%, rgba(255,255,255,0.52))',
  backdropFilter: blur,
  WebkitBackdropFilter: blur,
  border: '1px solid rgba(255,255,255,0.8)',
  boxShadow:
    '0 24px 60px rgba(20,45,60,0.2), inset 0 1px 0 #fff, inset 0 0 28px rgba(255,255,255,0.4)',
  '@media (prefers-reduced-transparency: reduce)': { background: '#fff' },
} as const;

/** A clear piece of glass that lies on a frosted one. */
export const clearGlass = {
  background: 'linear-gradient(145deg, rgba(255,255,255,0.62), rgba(255,255,255,0.22))',
  border: '1px solid rgba(255,255,255,0.9)',
  boxShadow: '0 12px 32px rgba(20,45,60,0.1), inset 0 1px 0 #fff',
} as const;

/** Shows which button the keyboard has reached. */
export const focusRing = {
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: '3px' },
} as const;

/** A shine for the main buttons, so that they look like coloured glass. */
export const colouredGlass = {
  ...focusRing,
  backgroundImage: 'linear-gradient(rgba(255,255,255,0.24), rgba(255,255,255,0) 60%)',
  boxShadow: '0 10px 24px rgba(106,57,245,0.3), inset 0 1px 0 rgba(255,255,255,0.5)',
} as const;

/** The colours of the logo, from its first letter to its last. */
export const LOGO_COLOURS = 'linear-gradient(90deg, #6327e4, #054add 38%, #016dc0 63%, #01a889)';

export const riseUp = keyframes`
  from { opacity: 0; transform: translateY(70px) scale(0.96); animation-timing-function: ease-out; }
  50% { opacity: 1; }
`;
export const fallBehind = keyframes`to { opacity: 0; transform: translateY(90px) scale(0.94); }`;
export const slideUp = keyframes`
  from { transform: translateY(26px); }
  to { transform: translateY(-18px); }
`;

/**
 * Plays a movement with the scroll position, so it also runs back when the visitor scrolls up.
 * Without it the page stands still: for people who asked for less movement, and in browsers that
 * cannot do it yet.
 */
export function withScroll(
  movement: ReturnType<typeof keyframes>,
  range: string,
  along = 'view()',
) {
  return {
    '@media (prefers-reduced-motion: no-preference)': {
      '@supports (animation-timeline: view())': {
        animation: `${movement} linear both`,
        animationTimeline: along,
        animationRange: range,
      },
    },
  };
}
