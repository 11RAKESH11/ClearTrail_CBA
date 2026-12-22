import { sql } from 'kysely';
import { FEATURE_VERSION } from './daily-features';
import { MODEL_VERSION } from './model-version';

/** The most unusual scored day among the days of an alert's own transactions (India time). */
export function alertScore<T>(column: 'score' | 'percentile' | 'detail') {
  const value = {
    score: sql`s.score`,
    percentile: sql`s.percentile`,
    detail: sql`jsonb_build_object('day', s.day::text, 'percentile', s.percentile,
      'modelVersion', s.model_version, 'reasons', s.contributions, 'scoredAt', s.created_at)`,
  }[column];
  return sql<T | null>`(
    select ${value}
    from anomaly_scores s
    where s.customer_id = alerts.customer_id
      and s.model_version = ${MODEL_VERSION}
      and s.feature_version = ${FEATURE_VERSION}
      and s.day in (
        select (t.posted_at at time zone 'Asia/Kolkata')::date
        from alert_evaluations ae
        join evaluations e on e.id = ae.evaluation_id
        join transactions t on t.id = e.transaction_id
        where ae.alert_id = alerts.id
      )
    order by s.score desc, s.day desc
    limit 1
  )`;
}
