import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { signInEmails } from '../src/demo/people';

const needed = { DATABASE_URL: 'postgres://localhost/bank', JWT_SECRET: 'x'.repeat(32) };

describe('settings for the demonstration users', () => {
  it('gives the five main users the addresses from the settings', () => {
    const emailOf = signInEmails(loadConfig({ ...needed, DEMO_CUSTOMER_EMAIL: 'me@example.test' }));
    expect(['asha', 'teller', 'arjun', 'priya'].map((key) => emailOf(key as 'asha'))).toEqual([
      'me@example.test',
      'teller@demobank.test',
      'investigator2@demobank.test',
      'priya@demobank.test',
    ]);
    expect(() => loadConfig({ ...needed, DEMO_ADMIN_EMAIL: 'admin' })).toThrow('DEMO_ADMIN_EMAIL');
  });

  it('accepts an easy password only while the application stays on this computer', () => {
    const easy = { ...needed, DEMO_PASSWORD: 'easy' };
    expect(loadConfig(easy).DEMO_PASSWORD).toBe('easy');
    const online = { APP_ORIGIN: 'https://bank.example.test' };
    expect(() => loadConfig({ ...easy, ...online })).toThrow('DEMO_PASSWORD: needs 15 characters');
    expect(
      loadConfig({ ...needed, ...online, DEMO_PASSWORD: 'a long phrase of words' }).DEMO_PASSWORD,
    ).toBeDefined();
  });
});
