// The schema's history, migration 77 and on (shipped ones are never edited).
import type { Db } from '../types';
import type { MigrationStep } from './step';

/**
 * A category's own regular payment rarer than monthly (no merchant: "Раз в 3 месяца" … "Раз в год") becomes a fund that
 * repeats: its amount to save, its charge's day (the next ones by its period), what its saving had to start with
 * («Уже отложено»). The payment, its saving and the category's items from this month on go (the fund puts its
 * contributions in). A category that was ever a fund keeps its payment as it was (its fund's history stays).
 */
async function rarerPaymentsToFunds(db: Db) {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rows = await db.all<{
    id: number;
    category_id: number;
    amount_minor: number;
    currency: string;
    period_months: number;
    due: string;
    start: number | null;
  }>(
    `SELECT r.id, r.category_id, r.amount_minor, r.currency, r.period_months, r.due,
        (SELECT v.start_minor FROM payment_savings v WHERE v.payment_id = r.id AND v.closed_ym IS NULL) AS start
      FROM recurring_payments r JOIN categories c ON c.id = r.category_id
      WHERE r.merchant_key IS NULL AND coalesce(r.period_unit, 'month') = 'month' AND r.period_months > 1
        AND r.due IS NOT NULL AND (r.until IS NULL OR r.until >= ?) AND c.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM funds f WHERE f.category_id = r.category_id)`,
    [`${ym}-01`],
  );
  for (const r of rows) {
    await db.run(
      `INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym, closed_ym, released_minor, period)
        VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
      [r.category_id, r.amount_minor, r.currency, r.due, r.start ?? 0, ym, r.period_months],
    );
    await db.run(
      'DELETE FROM payment_contributions WHERE saving_id IN (SELECT id FROM payment_savings WHERE payment_id = ?)',
      [r.id],
    );
    await db.run('DELETE FROM payment_savings WHERE payment_id = ?', [r.id]);
    await db.run('DELETE FROM recurring_payments WHERE id = ?', [r.id]);
    await db.run(
      `UPDATE categories SET plan_kind = 'fund', impulse = 0,
        recurring = CASE WHEN EXISTS (SELECT 1 FROM recurring_payments WHERE category_id = categories.id) THEN recurring ELSE 0 END
        WHERE id = ?`,
      [r.category_id],
    );
    await db.run('DELETE FROM plan_items WHERE category_id = ? AND ym >= ?', [r.category_id, ym]);
  }
}

export const STEPS_77_ON: MigrationStep[][] = [
  // 77: a fund that repeats (a payment rarer than monthly: "Раз в год" — saved up for each time): `period` in months, its
  // `due` the first charge (the next ones by the period); null — once
  ['ALTER TABLE funds ADD COLUMN period INTEGER', rarerPaymentsToFunds],
];
