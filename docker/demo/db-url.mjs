const { DATABASE_USER, DATABASE_PASSWORD } = process.env;

if (!DATABASE_USER || !DATABASE_PASSWORD) {
  process.stderr.write('Database credentials are missing.\n');
  process.exit(1);
}

process.stdout.write(
  `postgres://${encodeURIComponent(DATABASE_USER)}:${encodeURIComponent(DATABASE_PASSWORD)}@db:5432/cleartrail_demo`,
);
