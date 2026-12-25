import SvgIcon, { type SvgIconProps } from '@mui/material/SvgIcon';

const paths = {
  home: 'M3 10.8 12 3l9 7.8V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  accounts:
    'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm0 3.5h18M7 15.5h3',
  transfer: 'M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4',
  beneficiaries:
    'M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m15-6a4 4 0 0 1 3 4v2M13.5 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-3.8a4 4 0 0 1 0 7.6',
  history: 'M3 11a9 9 0 1 1 1.8 6.4M3 5v6h6m3-4v5l3.4 2',
  profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 20v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1',
  customers: 'M10.5 14a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4 20v-1a4 4 0 0 1 4-4h2m5-1 5 5',
  cash: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM7 12h.01M17 12h.01',
  myWork: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12H4zm4-2V3m8 2V3M4 10h16m-11 5 2 2 4-4',
  alerts:
    'M10.3 4.5a1.9 1.9 0 0 1 3.4 0l7.2 12.6a1.9 1.9 0 0 1-1.6 2.9H4.7a1.9 1.9 0 0 1-1.6-2.9zm1.7 4.2v4.6m0 3.3h.01',
  cases:
    'M4 7h6l2 2h8v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zm0 0V5a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2',
  network:
    'M13.6 7.6 18 16m-7.6-8.4L6 16m2 2h8M12 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm-7 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm14 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  rings:
    'M14.3 4.9a7.5 7.5 0 0 1 5 8.7M17 17.6a7.5 7.5 0 0 1-10 0M4.7 13.6a7.5 7.5 0 0 1 5-8.7m4.6-.4a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0Zm6.5 11.25a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0Zm-13 0a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0Z',
  dashboard: 'M4 19V5m0 14h16M8 15v-4m4 4V8m4 7V5m4 10v-5',
  approvals: 'M9 3h6l1 2h3v16H5V5h3zM9 3v4h6V3m-6 10 2 2 4-4',
  audit: 'M6 3h8l4 4v14H6zm8 0v5h4M9 12h6m-6 4h6',
  rules: 'M4 6h6m4 0h6M4 12h10m4 0h2M4 18h3m4 0h9m-10-14v4m4 2v4m-7 2v4',
  ruleLab: 'M9 3h6m-5 0v7l-6 8a1.8 1.8 0 0 0 1.5 3h13a1.8 1.8 0 0 0 1.5-3l-6-8V3M7 15h10',
  modelResults: 'M4 4v16h16M8 15l3.5-4 3 2.5L20 7',
  system: 'M3 12h4l2.6-6 4.4 12 2.7-6H21',
  staffUsers: 'M12 3 5 6v5c0 4.8 2.8 8 7 10 4.2-2 7-5.2 7-10V6zm-3 9 2 2 4-4',
  bell: 'M18 9a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 15 18 9Zm-4.3 11a2 2 0 0 1-3.4 0',
  chevronDown: 'm6 9 6 6 6-6',
  arrowRight: 'M4 12h15m-6-6 6 6-6 6',
  arrowLeft: 'M20 12H5m6 6-6-6 6-6',
  moneyIn: 'M17 7 7 17m9 0H7V8',
  moneyOut: 'M7 17 17 7M8 7h9v9',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  bank: 'M4 10h16L12 4zm2.5 0v7m3.7-7v7m3.6-7v7m3.7-7v7M4 20h16',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3m-11 0h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Zm6 4v2',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm3 15h2',
  signOut: 'M10 17v3H4V4h6v3m-1 5h11m-4-4 4 4-4 4',
} as const;

export function UiIcon({ name, ...props }: SvgIconProps & { name: keyof typeof paths }) {
  return (
    <SvgIcon {...props}>
      <path
        d={paths[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </SvgIcon>
  );
}
