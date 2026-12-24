import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { useId, useState } from 'react';
import { clearGlass } from './glass';
import { PicturePanel, type Picture } from './Screenshot';

export interface Feature {
  title: string;
  text: string;
  picture: Picture;
}

const enter = {
  '@media (prefers-reduced-motion: no-preference)': {
    animation: 'cleartrail-enter 360ms ease-out both',
  },
};

/** A list of features and one large picture. Choosing a feature shows its text and its picture. */
export function ProductTour({ features }: { features: Feature[] }) {
  const [chosen, setChosen] = useState(0);
  const id = useId();

  return (
    <Box
      component="ul"
      sx={{
        position: 'relative',
        listStyle: 'none',
        m: 0,
        p: 0,
        // On a wide screen the picture stands beside the list, so the list keeps room for it.
        aspectRatio: { md: '2.12 / 1' },
      }}
    >
      {features.map(({ title, text, picture }, index) => {
        const open = index === chosen;
        return (
          <Box
            component="li"
            key={title}
            sx={{
              width: { md: '33%' },
              mb: 1,
              px: 2,
              border: '1px solid transparent',
              borderRadius: '16px',
              '&:hover': { bgcolor: 'rgba(255,255,255,0.4)' },
              ...(open && clearGlass),
            }}
          >
            <Typography variant="h3">
              <ButtonBase
                disableRipple
                aria-expanded={open}
                aria-controls={`${id}-${index}`}
                onClick={() => setChosen(index)}
                sx={{
                  width: '100%',
                  justifyContent: 'flex-start',
                  gap: 1.5,
                  py: 1.75,
                  borderRadius: '8px',
                  font: 'inherit',
                  fontSize: '1.0625rem',
                  letterSpacing: '-0.01em',
                  textAlign: 'left',
                  '&:hover > span': { borderColor: 'primary.main' },
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
                }}
              >
                <Box
                  component="span"
                  aria-hidden
                  sx={{
                    width: 14,
                    height: 14,
                    flexShrink: 0,
                    borderRadius: '50%',
                    border: open ? '4px solid' : '2px solid',
                    borderColor: open ? 'primary.main' : '#5d6b85',
                    bgcolor: '#fff',
                  }}
                />
                {title}
              </ButtonBase>
            </Typography>
            <Box id={`${id}-${index}`} hidden={!open}>
              <Typography sx={{ pl: 3.25, pb: 2.25, ...enter }}>{text}</Typography>
              <Box
                sx={{
                  ...enter,
                  position: { md: 'absolute' },
                  top: 0,
                  right: 0,
                  width: { md: '63.5%' },
                  pb: { xs: 2, md: 0 },
                }}
              >
                <PicturePanel {...picture} />
              </Box>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
