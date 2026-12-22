/** Occupation categories collected at registration for the simulated KYC declaration. */
export const OCCUPATIONS = [
  { code: 'SALARIED', label: 'Salaried employee' },
  { code: 'SELF_EMPLOYED', label: 'Self-employed professional' },
  { code: 'BUSINESS_OWNER', label: 'Business owner' },
  { code: 'STUDENT', label: 'Student' },
  { code: 'RETIRED', label: 'Retired' },
  { code: 'HOMEMAKER', label: 'Homemaker' },
  { code: 'OTHER', label: 'Other' },
] as const;

export type OccupationCode = (typeof OCCUPATIONS)[number]['code'];
export const OCCUPATION_CODES = OCCUPATIONS.map((o) => o.code) as [
  OccupationCode,
  ...OccupationCode[],
];
