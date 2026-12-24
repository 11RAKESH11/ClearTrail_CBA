import { createTheme } from '@mui/material/styles';

const border = '#e4e7ec';

const textFont = '"DM Sans Variable", "Segoe UI", system-ui, -apple-system, sans-serif';

/** For amounts: digits of one width, so that they line up. See digits.css. */
export const digits = {
  fontFamily: `"Inter Digits", ${textFont}`,
  fontVariantNumeric: 'tabular-nums',
};

export const theme = createTheme({
  palette: {
    primary: { main: '#3550dc', dark: '#2a40b8', light: '#eef2ff', contrastText: '#ffffff' },
    secondary: { main: '#000000' },
    success: { main: '#067a57' },
    warning: { main: '#b54708' },
    error: { main: '#c4281c' },
    info: { main: '#2563a8' },
    text: { primary: '#000000', secondary: '#000000' },
    background: { default: '#f7f8fa', paper: '#ffffff' },
    divider: border,
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: textFont,
    fontSize: 14,
    h1: {
      fontSize: 'clamp(1.5rem, 1.4rem + 0.45vw, 1.75rem)',
      fontWeight: 600,
      lineHeight: 1.25,
      letterSpacing: '-0.015em',
    },
    h2: { fontSize: '1.125rem', fontWeight: 600, lineHeight: 1.4, letterSpacing: '-0.005em' },
    h3: { fontSize: '1rem', fontWeight: 600, lineHeight: 1.45, letterSpacing: 0 },
    h4: { fontWeight: 600, letterSpacing: '-0.015em' },
    h5: { fontWeight: 600, letterSpacing: '-0.01em' },
    h6: { fontWeight: 600, letterSpacing: '-0.005em' },
    body1: { fontSize: '0.9375rem', lineHeight: 1.55 },
    body2: { fontSize: '0.875rem', lineHeight: 1.5 },
    caption: { fontSize: '0.8125rem', lineHeight: 1.45 },
    overline: {
      fontSize: '0.8125rem',
      fontWeight: 500,
      letterSpacing: 0,
      lineHeight: 1.6,
      textTransform: 'none',
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        html: { scrollPaddingTop: 76 },
        body: { WebkitFontSmoothing: 'antialiased' },
        ':focus-visible': { outline: '2px solid #3550dc', outlineOffset: 2 },
        '::selection': { color: '#000000', background: '#d5dcff' },
        '@keyframes cleartrail-enter': {
          from: { opacity: 0, transform: 'translateY(6px)' },
          to: { opacity: 1, transform: 'translateY(0)' },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { textTransform: 'none', fontWeight: 600, borderRadius: 8 },
        sizeMedium: { minHeight: 38 },
        outlinedPrimary: {
          color: '#000000',
          borderColor: '#d0d5dd',
          backgroundColor: '#fff',
          '&:hover': { borderColor: '#98a2b3', backgroundColor: '#f9fafb' },
        },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: '#fff',
          '&:hover:not(.Mui-focused):not(.Mui-error):not(.Mui-disabled) .MuiOutlinedInput-notchedOutline':
            { borderColor: '#667085' },
        },
        notchedOutline: { borderColor: '#aab2c0' },
      },
    },
    MuiPaper: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: {
        outlined: { borderColor: border, boxShadow: '0 1px 2px rgba(16,24,40,0.04)' },
        rounded: { borderRadius: 12 },
      },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 14, '&:focus-visible': { outline: 'none' } } },
    },
    MuiMenu: {
      styleOverrides: {
        paper: { marginTop: 4, borderRadius: 10, boxShadow: '0 12px 28px rgba(16,24,40,0.12)' },
      },
    },
    MuiMenuItem: { styleOverrides: { root: { fontSize: '0.875rem' } } },
    MuiListItemButton: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiChip: { styleOverrides: { root: { borderRadius: 6, fontWeight: 550 } } },
    MuiAlert: {
      styleOverrides: { root: { alignItems: 'flex-start', borderRadius: 10, color: '#000000' } },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: '#eceef2', fontSize: '0.875rem' },
        alignRight: digits,
        sizeSmall: { padding: '11px 16px' },
        head: {
          fontSize: '0.8125rem',
          fontWeight: 500,
          color: '#000000',
          backgroundColor: '#f9fafb',
        },
      },
    },
    MuiTableRow: {
      styleOverrides: { root: { '&:last-child > td, &:last-child > th': { borderBottom: 0 } } },
    },
    MuiTablePagination: { styleOverrides: { root: { borderTop: `1px solid ${border}` } } },
    MuiDialogTitle: {
      styleOverrides: { root: { fontSize: '1.125rem', padding: '20px 24px 8px' } },
    },
    MuiDialogActions: {
      // Buttons that do not fit next to each other go below each other, the main one on top.
      styleOverrides: { root: { flexWrap: 'wrap-reverse', rowGap: 8, padding: '12px 24px 20px' } },
    },
    MuiLink: { defaultProps: { underline: 'hover' } },
    MuiTab: {
      styleOverrides: {
        root: { textTransform: 'none', fontWeight: 500, minWidth: 0, minHeight: 46 },
      },
    },
  },
});
