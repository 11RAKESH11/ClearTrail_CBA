import Box from '@mui/material/Box';
import { clearGlass, slideUp, withScroll } from './glass';

export interface Picture {
  src: string;
  alt: string;
  width: number;
  height: number;
}

/** A picture of the app with a border of glass, as wide as the space it gets. */
export function Screenshot({ src, alt, width, height }: Picture) {
  return (
    <Box
      component="img"
      src={src}
      alt={alt}
      loading="lazy"
      sx={{
        display: 'block',
        width: '100%',
        // Keeps the place free until the picture is there, so that the page does not jump.
        aspectRatio: `auto ${width} / ${height}`,
        borderRadius: '14px',
        boxShadow:
          '0 0 0 1px rgba(255,255,255,0.95), 0 0 0 8px rgba(255,255,255,0.38), 0 0 0 9px rgba(255,255,255,0.75), 0 26px 50px rgba(20,45,60,0.24)',
      }}
    />
  );
}

/** A picture on a pane of glass. A short one stands in the middle. A long one runs out below. */
export function PicturePanel(picture: Picture) {
  return (
    <Box
      sx={{
        ...clearGlass,
        aspectRatio: { xs: '5 / 4', md: '4 / 3' },
        minHeight: 0,
        // Not "hidden": the picture must follow the scrolling of the page, not of this box.
        overflow: 'clip',
        display: 'flex',
        flexDirection: 'column',
        p: { xs: '7%', md: '8% 9%' },
        borderRadius: '18px',
      }}
    >
      {/* Never so large that it looks blurred. A sharp screen needs two dots of the file for every
          pixel, so the picture stays smaller there. */}
      <Box
        sx={[
          { my: 'auto', mx: 'auto', width: '100%', maxWidth: picture.width / 1.5 },
          { '@media (min-resolution: 1.75dppx)': { maxWidth: picture.width / 2 } },
          withScroll(slideUp, 'cover'),
        ]}
      >
        <Screenshot {...picture} />
      </Box>
    </Box>
  );
}
