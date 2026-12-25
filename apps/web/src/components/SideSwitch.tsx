import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import type { ComponentProps } from 'react';
import type { Side } from './Showcase';
import { UiIcon } from './UiIcon';

const options: { side: Side; label: string; icon: ComponentProps<typeof UiIcon>['name'] }[] = [
  { side: 'customer', label: 'Customer', icon: 'profile' },
  { side: 'staff', label: 'Bank staff', icon: 'bank' },
];

/**
 * Says who is signing in. It changes only what the page tells them: what somebody may do is decided
 * by the role that the server keeps with their account.
 */
export function SideSwitch({ side, onChange }: { side: Side; onChange(side: Side): void }) {
  return (
    <ToggleButtonGroup
      exclusive
      fullWidth
      value={side}
      onChange={(_event, next: Side | null) => next && onChange(next)}
      aria-label="Who is signing in"
      sx={{
        position: 'relative',
        p: 0.5,
        borderRadius: '12px',
        bgcolor: '#f3f4f7',
        // The white field behind the chosen side slides over to the other one.
        '&::before': {
          content: '""',
          position: 'absolute',
          top: 4,
          bottom: 4,
          left: 4,
          width: 'calc(50% - 4px)',
          borderRadius: '9px',
          bgcolor: '#fff',
          boxShadow: '0 1px 3px rgba(16,24,40,0.16)',
          transform: side === 'staff' ? 'translateX(100%)' : 'none',
          '@media (prefers-reduced-motion: no-preference)': {
            transition: 'transform 220ms cubic-bezier(0.3, 0.9, 0.4, 1)',
          },
        },
      }}
    >
      {options.map((option) => (
        <ToggleButton
          key={option.side}
          value={option.side}
          sx={{
            position: 'relative',
            gap: 1,
            minHeight: 40,
            py: 0,
            border: 0,
            borderRadius: '9px !important',
            fontSize: '0.90625rem',
            fontWeight: 500,
            textTransform: 'none',
            color: 'text.primary',
            '&:hover, &.Mui-selected, &.Mui-selected:hover': {
              bgcolor: 'transparent',
              color: 'text.primary',
            },
            '&.Mui-selected': { fontWeight: 600 },
            '&.Mui-selected svg': { color: 'primary.main' },
          }}
        >
          <UiIcon name={option.icon} sx={{ fontSize: 19 }} />
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
