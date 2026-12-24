import { hasPermission, ROLE_LABELS } from '@cleartrail/core';
import {
  AppBar,
  Avatar,
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Toolbar,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth, useUser } from '../auth/AuthProvider';
import { AlertBell } from '../components/AlertBell';
import { Brand } from '../components/Brand';
import { UiIcon } from '../components/UiIcon';
import { UnfinishedSignInDialog } from '../components/UnfinishedSignInDialog';
import { NAVIGATION, navItemFor, type PageKey } from '../navigation';

const drawerWidth = 244;
const foldedWidth = 67;

// On a wide screen the menu shows only its icons. It opens over the page, so that the page does not
// move, while the mouse is on it or the keyboard is in it. Without a mouse it always stays open.
const canFold = '@media (min-width:900px) and (hover:hover)';
const unfolded = {
  width: drawerWidth,
  boxShadow: '12px 0 32px rgba(16,24,40,0.12)',
  '& .MuiTypography-root': { opacity: 1 },
  '& img': { width: 184 },
};
const foldingMenu = {
  width: foldedWidth,
  overflowX: 'hidden',
  whiteSpace: 'nowrap',
  '& .MuiTypography-root': { opacity: 0 },
  // Only the first letter of the logo is left.
  '& img': { width: 20, height: 23, maxWidth: 'none', objectFit: 'cover', objectPosition: 'left' },
  '&:hover': unfolded,
  '&:has(:focus-visible)': unfolded,
  '@media (prefers-reduced-motion: no-preference)': {
    transition: 'width 180ms ease, box-shadow 180ms ease',
    '& .MuiTypography-root': { transition: 'opacity 180ms ease' },
    '& img': { transition: 'width 180ms ease' },
  },
} as const;
const administration = new Set<PageKey>([
  'profile',
  'rules',
  'ruleLab',
  'audit',
  'staffUsers',
  'system',
]);

export function AppShell() {
  const user = useUser();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const wide = useMediaQuery('(min-width:900px)');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const isCustomer = user.role === 'CUSTOMER';
  const roleLabel = ROLE_LABELS[user.role];
  const navigation = NAVIGATION[user.role];
  const currentPage = navItemFor(user.role, location.pathname);
  const initials = user.fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((name) => [...name][0])
    .join('');
  const navGroups = [
    {
      label: isCustomer ? 'Banking' : 'Workspace',
      items: navigation.filter((item) => !administration.has(item.page)),
    },
    {
      label: isCustomer ? 'Account settings' : 'Administration',
      items: navigation.filter((item) => administration.has(item.page)),
    },
  ];

  async function handleSignOut() {
    setMenuAnchor(null);
    await signOut();
    navigate('/sign-in', { replace: true });
  }

  return (
    <Box sx={{ display: 'flex', minHeight: '100dvh' }}>
      <Button
        component="a"
        href="#main-content"
        variant="contained"
        sx={{
          position: 'fixed',
          left: 12,
          top: 10,
          zIndex: (t) => t.zIndex.modal + 1,
          transform: 'translateY(-160%)',
          '&:focus-visible': { transform: 'none' },
        }}
      >
        Skip to content
      </Button>

      <Drawer
        variant={wide ? 'permanent' : 'temporary'}
        open={wide || mobileOpen}
        onClose={() => setMobileOpen(false)}
        slotProps={{ paper: { variant: 'elevation' } }}
        sx={{
          width: wide ? drawerWidth : 0,
          flexShrink: 0,
          [canFold]: { width: foldedWidth },
          '& .MuiDrawer-paper': {
            width: drawerWidth,
            display: 'flex',
            flexDirection: 'column',
            boxSizing: 'border-box',
            bgcolor: '#ffffff',
            borderRight: '1px solid',
            borderColor: 'divider',
            [canFold]: foldingMenu,
          },
        }}
      >
        <Box
          sx={{
            minHeight: 69,
            borderBottom: '1px solid',
            borderColor: 'divider',
            display: 'flex',
            px: 2.875,
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <Box
            component={Link}
            to="/"
            aria-label="ClearTrail overview"
            onClick={() => setMobileOpen(false)}
            sx={{ display: 'inline-flex', minWidth: 0, borderRadius: 1 }}
          >
            <Brand />
          </Box>
          {!wide && (
            <IconButton
              aria-label="Close navigation"
              size="small"
              onClick={() => setMobileOpen(false)}
            >
              <UiIcon name="close" fontSize="small" />
            </IconButton>
          )}
        </Box>
        <Box
          component="nav"
          id="main-navigation"
          aria-label="Main"
          sx={{ px: 1.5, pt: 1.5, pb: 2 }}
        >
          {navGroups
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <Box key={group.label} sx={{ '& + &': { mt: 2.5 } }}>
                <Typography
                  component="div"
                  variant="overline"
                  sx={{ color: 'text.secondary', px: 1.5, mb: 0.75 }}
                >
                  {group.label}
                </Typography>
                <List disablePadding>
                  {group.items.map((item) => (
                    <ListItem key={item.path} disablePadding sx={{ mb: 0.35 }}>
                      <ListItemButton
                        component={NavLink}
                        to={item.path}
                        end
                        selected={currentPage?.path === item.path}
                        onClick={() => setMobileOpen(false)}
                        sx={{
                          px: 1.5,
                          minHeight: 38,
                          py: 0.5,
                          color: '#000000',
                          '&:hover': { bgcolor: '#f2f4f7' },
                          '&.Mui-selected, &.Mui-selected:hover': {
                            bgcolor: 'primary.light',
                            color: 'primary.dark',
                          },
                          '&.Mui-selected .MuiListItemText-primary': { fontWeight: 600 },
                        }}
                      >
                        <ListItemIcon sx={{ color: 'inherit', minWidth: 30 }}>
                          <UiIcon name={item.page} sx={{ fontSize: 18 }} />
                        </ListItemIcon>
                        <ListItemText
                          primary={item.label}
                          slotProps={{ primary: { fontSize: '0.875rem', fontWeight: 500 } }}
                        />
                      </ListItemButton>
                    </ListItem>
                  ))}
                </List>
              </Box>
            ))}
        </Box>
        <Box sx={{ px: 2.75, pb: 2.5, pt: 1.5, mt: 'auto' }}>
          <Divider sx={{ mb: 2 }} />
          <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center' }}>
            <Box
              aria-hidden
              sx={{
                height: 8,
                width: 8,
                borderRadius: '50%',
                bgcolor: '#12a37a',
                boxShadow: '0 0 0 4px #dff5ed',
                flexShrink: 0,
                ml: 0.875,
              }}
            />
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Demo Bank
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Simulation environment
              </Typography>
            </Box>
          </Box>
        </Box>
      </Drawer>

      <Box sx={{ flex: 1, minWidth: 0 }}>
        <AppBar
          position="sticky"
          color="inherit"
          variant="elevation"
          elevation={0}
          sx={{ borderBottom: '1px solid', borderColor: 'divider', bgcolor: '#fff' }}
        >
          <Toolbar
            disableGutters
            sx={{ minHeight: { xs: 60, md: 68 }, px: { xs: 2, sm: 3, lg: 4 }, gap: 1.4 }}
          >
            {!wide && (
              <IconButton
                aria-label="Open navigation"
                aria-controls={mobileOpen ? 'main-navigation' : undefined}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen(true)}
                sx={{ ml: -0.75 }}
              >
                <UiIcon name="menu" />
              </IconButton>
            )}
            {wide ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.3, minWidth: 0 }}>
                <Typography variant="body2" color="text.secondary">
                  {isCustomer ? 'Banking' : 'Workspace'}
                </Typography>
                <Typography aria-hidden color="text.secondary" variant="body2">
                  /
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                  {currentPage?.label ?? 'Page not found'}
                </Typography>
              </Box>
            ) : (
              <Brand />
            )}
            <Box sx={{ flexGrow: 1 }} />
            {hasPermission(user.role, 'monitoring.read') && <AlertBell />}
            <Button
              color="inherit"
              onClick={(event) => setMenuAnchor(event.currentTarget)}
              aria-haspopup="menu"
              aria-controls={menuAnchor ? 'user-menu' : undefined}
              aria-expanded={Boolean(menuAnchor)}
              sx={{
                gap: 1.1,
                px: { xs: 0.5, sm: 1 },
                py: 0.5,
                minWidth: 0,
                bgcolor: { sm: '#f3f4f7' },
                '&:hover': { bgcolor: '#e8eaee' },
                textAlign: 'left',
                flexShrink: 0,
              }}
            >
              <Avatar
                aria-hidden
                sx={{
                  width: 32,
                  height: 32,
                  bgcolor: '#e6deff',
                  color: 'primary.dark',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                }}
              >
                {initials}
              </Avatar>
              <Box
                component="span"
                sx={{
                  display: 'grid',
                  minWidth: 0,
                  position: { xs: 'absolute', sm: 'static' },
                  width: { xs: '1px', sm: 'auto' },
                  height: { xs: '1px', sm: 'auto' },
                  clipPath: { xs: 'inset(50%)', sm: 'none' },
                  overflow: 'hidden',
                }}
              >
                <Typography
                  component="span"
                  variant="body2"
                  noWrap
                  sx={{ fontWeight: 600, lineHeight: 1.28, maxWidth: 180 }}
                >
                  {user.fullName}
                </Typography>
                <Typography
                  component="span"
                  variant="caption"
                  color="text.secondary"
                  sx={{ lineHeight: 1.35 }}
                >
                  {roleLabel}
                </Typography>
              </Box>
              <UiIcon
                name="chevronDown"
                sx={{ fontSize: 16, color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}
              />
            </Button>
            <Menu
              id="user-menu"
              anchorEl={menuAnchor}
              open={Boolean(menuAnchor)}
              onClose={() => setMenuAnchor(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              <MenuItem disabled sx={{ '&.Mui-disabled': { opacity: 1 } }}>
                {user.email}
              </MenuItem>
              <Divider />
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  navigate('/change-password');
                }}
              >
                <ListItemIcon>
                  <UiIcon name="lock" fontSize="small" />
                </ListItemIcon>
                Change password
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  navigate('/two-step');
                }}
              >
                <ListItemIcon>
                  <UiIcon name="phone" fontSize="small" />
                </ListItemIcon>
                Two-step sign-in
              </MenuItem>
              <MenuItem onClick={() => void handleSignOut()}>
                <ListItemIcon>
                  <UiIcon name="signOut" fontSize="small" />
                </ListItemIcon>
                Sign out
              </MenuItem>
            </Menu>
          </Toolbar>
        </AppBar>
        <Box
          component="main"
          id="main-content"
          tabIndex={-1}
          sx={{
            px: { xs: 2, sm: 3, lg: 4 },
            py: { xs: 2.5, md: 3.5 },
            maxWidth: 1540,
            mx: 'auto',
            '&:focus': { outline: 'none' },
          }}
        >
          <Outlet />
        </Box>
      </Box>
      <UnfinishedSignInDialog />
    </Box>
  );
}
