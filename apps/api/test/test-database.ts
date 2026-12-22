export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://cleartrail:cleartrail@localhost:5439/cleartrail_test';
