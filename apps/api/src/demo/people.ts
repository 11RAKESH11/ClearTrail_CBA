import type { OccupationCode, Role } from '@cleartrail/core';
import type { Config } from '../config';

/** Fictional staff. Every demonstration user shares DEMO_PASSWORD. */
export const STAFF = {
  admin: { fullName: 'Farah Khan', role: 'ADMIN' },
  supervisor: { fullName: 'Joseph Mathew', role: 'SUPERVISOR' },
  meera: { fullName: 'Meera Iyer', role: 'INVESTIGATOR' },
  arjun: { fullName: 'Arjun Menon', role: 'INVESTIGATOR' },
  teller: { fullName: 'Ravi Kumar', role: 'TELLER' },
} as const satisfies Record<string, { fullName: string; role: Role }>;
export type StaffKey = keyof typeof STAFF;

export interface Person {
  name: string;
  occupation: OccupationCode;
  /** Declared monthly turnover in rupees. */
  declared: number;
  openedDaysAgo: number;
  /** Cash deposits on the day after opening, in rupees. */
  opening: number[];
  /** Monthly salary in rupees, credited through payroll. */
  salary?: number;
  /** Weekly business takings in rupees, deposited in cash. */
  takings?: number;
  /** Chance of a routine payment on any day. Zero leaves the account idle. */
  activity: number;
}

export const PEOPLE = {
  // Ordinary customers.
  asha: person('Asha Rao', 'SALARIED', 85_000, 410, [60_000], 0.45, { salary: 85_000 }),
  ishaan: person('Ishaan Verma', 'SALARIED', 62_000, 380, [45_000], 0.4, { salary: 62_000 }),
  kavya: person('Kavya Reddy', 'SALARIED', 95_000, 365, [70_000], 0.4, { salary: 95_000 }),
  farhan: person('Farhan Ali', 'SALARIED', 54_000, 340, [30_000], 0.4, { salary: 54_000 }),
  divya: person('Divya Krishnan', 'SALARIED', 78_000, 330, [55_000], 0.4, { salary: 78_000 }),
  mohit: person('Mohit Agarwal', 'SALARIED', 68_000, 300, [40_000], 0.35, { salary: 68_000 }),
  ritu: person('Ritu Saxena', 'SALARIED', 58_000, 290, [40_000], 0.35, { salary: 58_000 }),
  joel: person('Joel Fernandes', 'SALARIED', 72_000, 280, [50_000], 0.35, { salary: 72_000 }),
  pooja: person('Pooja Shenoy', 'SALARIED', 49_000, 270, [35_000], 0.35, { salary: 49_000 }),
  sameer: person('Sameer Kulkarni', 'SALARIED', 88_000, 260, [60_000], 0.35, { salary: 88_000 }),
  neha: person('Neha Tiwari', 'SALARIED', 51_000, 250, [30_000], 0.35, { salary: 51_000 }),
  yusuf: person('Yusuf Siddiqui', 'SALARIED', 66_000, 240, [45_000], 0.35, { salary: 66_000 }),
  geeta: person('Geeta Bhatt', 'HOMEMAKER', 25_000, 320, [80_000], 0.15),
  // Business customers whose ordinary activity can look unusual.
  lakshmi: person('Lakshmi Pillai', 'BUSINESS_OWNER', 300_000, 400, [60_000], 0.3, {
    takings: 48_000,
  }),
  imran: person('Imran Sheikh', 'BUSINESS_OWNER', 450_000, 390, [150_000], 0.3, {
    takings: 70_000,
  }),
  meenakshi: person('Meenakshi Sundaram', 'BUSINESS_OWNER', 1_500_000, 420, [200_000], 0.3, {
    takings: 75_000,
  }),
  // Large, explainable property payments.
  suresh: person('Suresh Nair', 'SELF_EMPLOYED', 600_000, 350, [850_000, 850_000], 0.25),
  anand: person('Anand Deshpande', 'SELF_EMPLOYED', 600_000, 345, [850_000, 850_000], 0.25),
  // Customers behind the investigations.
  vikram: person('Vikram Shetty', 'STUDENT', 15_000, 130, [6_000], 0.1),
  nikhil: person('Nikhil Bansal', 'BUSINESS_OWNER', 400_000, 210, [90_000], 0.2),
  harish: person('Harish Gowda', 'RETIRED', 60_000, 320, [20_000], 0),
  tanvi: person('Tanvi Joshi', 'SALARIED', 72_000, 360, [140_000], 0.6, { salary: 72_000 }),
  sneha: person('Sneha Patil', 'STUDENT', 12_000, 150, [8_000], 0.1),
  deepak: person('Deepak Chauhan', 'SELF_EMPLOYED', 40_000, 110, [15_000], 0.1),
  rohan: person('Rohan Malhotra', 'BUSINESS_OWNER', 800_000, 230, [150_000], 0.2),
  priya: person('Priya Deshmukh', 'OTHER', 100_000, 95, [20_000], 0.1),
  karan: person('Karan Oberoi', 'SELF_EMPLOYED', 150_000, 98, [25_000], 0.1),
} satisfies Record<string, Person>;
export type PersonKey = keyof typeof PEOPLE;

/** Tells with which address somebody signs in. */
export function signInEmails(config: Config) {
  const chosen: Partial<Record<PersonKey | StaffKey, string>> = {
    asha: config.DEMO_CUSTOMER_EMAIL,
    teller: config.DEMO_TELLER_EMAIL,
    meera: config.DEMO_INVESTIGATOR_EMAIL,
    arjun: 'investigator2@demobank.test',
    supervisor: config.DEMO_SUPERVISOR_EMAIL,
    admin: config.DEMO_ADMIN_EMAIL,
  };
  return (key: PersonKey | StaffKey) => chosen[key] ?? `${key}@demobank.test`;
}

function person(
  name: string,
  occupation: OccupationCode,
  declared: number,
  openedDaysAgo: number,
  opening: number[],
  activity: number,
  income: Pick<Person, 'salary' | 'takings'> = {},
): Person {
  return { name, occupation, declared, openedDaysAgo, opening, activity, ...income };
}
