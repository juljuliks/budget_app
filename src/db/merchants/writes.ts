import { getDb } from '../index';
import type { Db } from '../types';
import { backfillRule, createRule } from '../../categorize/rules';
import { categoryChangeTotals } from '../../categorize/assign';
import { merchantSpendingSql, signedSpendSql } from '../spending';
import { KINDS } from './reads';

/**
 * Sets (or with null removes) a merchant's category; new operations get it (or arrive without one). `past`: its
 * operations that follow it (not the manual choices) change too ('change': to the new one, or to none), or keep theirs
 * as their own ('keep': they no longer follow the merchant).
 */
export async function setMerchantCategory(id: string, categoryId: number | null, past: 'change' | 'keep' = 'change') {
  // all or none: the rule and the operations that follow it change together
  await (await getDb()).transaction((db) => writeMerchantCategory(db, id, categoryId, past));
}

/** setMerchantCategory's writes, inside the transaction `db`. */
async function writeMerchantCategory(db: Db, id: string, categoryId: number | null, past: 'change' | 'keep') {
  // one category of its own: no longer of different ones (their list goes: on again, it is made anew)
  const wasMixed = !!(await db.get('SELECT 1 FROM mixed_merchants WHERE merchant_key = ?', [id]));
  await db.run('DELETE FROM mixed_merchants WHERE merchant_key = ?', [id]);
  await db.run('DELETE FROM merchant_categories WHERE merchant_key = ?', [id]);
  if (past === 'keep')
    await db.run(
      `UPDATE transactions SET category_source = 'user' WHERE merchant_key = ? AND category_source = 'rule'`,
      [id],
    );
  if (categoryId === null) {
    await db.run("DELETE FROM merchant_rules WHERE match_type = 'exact' AND pattern = ?", [id]);
    if (past === 'change') {
      await db.run(
        `UPDATE transactions SET category_id = NULL, category_source = NULL WHERE merchant_key = ? AND category_source = 'rule'
        AND ${merchantSpendingSql()}`,
        [id],
      );
    }
    return;
  }
  await createRule('exact', id, categoryId, db);
  if (past !== 'change') return;
  await backfillRule('exact', id, categoryId, db);
  // of different categories till now: its operations in this one follow it again (turning them on made them their own)
  if (wasMixed)
    await db.run(
      `UPDATE transactions SET category_source = 'rule' WHERE merchant_key = ? AND category_id = ? AND category_source = 'user'
        AND ${merchantSpendingSql()}`,
      [id, categoryId],
    );
}

/** A merchant's operations that follow its category (not the manual choices): how many, per currency how much. */
export async function merchantFollowers(
  id: string,
): Promise<{ count: number; totals: Array<{ currency: string; amount_minor: number }> }> {
  const db = await getDb();
  const rows = await db.all<{ currency: string; amount_minor: number; n: number }>(
    `SELECT currency, sum(${signedSpendSql()}) AS amount_minor, count(*) AS n FROM transactions
      WHERE merchant_key = ? AND category_source = 'rule' AND category_id IS NOT NULL
        AND ${merchantSpendingSql()}
      GROUP BY currency ORDER BY amount_minor DESC`,
    [id],
  );
  return {
    count: rows.reduce((a, r) => a + r.n, 0),
    totals: rows.map(({ currency, amount_minor }) => ({ currency, amount_minor })),
  };
}

/** A merchant's operations with no category of their own (no source): a category of its own given — they get it too. */
export async function merchantUncategorized(id: string): Promise<number> {
  const db = await getDb();
  return (
    (
      await db.get<{ n: number }>(
        `SELECT count(*) AS n FROM transactions WHERE merchant_key = ? AND category_source IS NULL AND ${merchantSpendingSql()}`,
        [id],
      )
    )?.n ?? 0
  );
}

/**
 * Marks a merchant as of different categories (on) or not (off). On, the first time: its category goes, its operations
 * keep theirs (those that followed it become their own), and its list starts with the categories they had, the most
 * used first — that one is the primary category new operations get. Off: new operations arrive without a category
 * until one is picked, the list goes (on again — made anew from its operations).
 */
export async function setMerchantMixed(id: string, on: boolean) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    if (!on) {
      await tx.run('DELETE FROM mixed_merchants WHERE merchant_key = ?', [id]);
      await tx.run('DELETE FROM merchant_categories WHERE merchant_key = ?', [id]);
      return;
    }
    const already = await tx.get('SELECT 1 FROM mixed_merchants WHERE merchant_key = ?', [id]);
    await tx.run('INSERT OR IGNORE INTO mixed_merchants (merchant_key, created_at) VALUES (?, ?)', [
      id,
      Math.floor(Date.now() / 1000),
    ]);
    if (already) return;
    const rows = await tx.all<{ category_id: number }>(
      `SELECT category_id FROM transactions WHERE merchant_key = ? AND category_id IS NOT NULL AND kind IN ${KINDS}
        GROUP BY category_id ORDER BY count(*) DESC, category_id`,
      [id],
    );
    for (let i = 0; i < rows.length; i++) {
      await tx.run('INSERT OR IGNORE INTO merchant_categories (merchant_key, category_id, position) VALUES (?, ?, ?)', [
        id,
        rows[i].category_id,
        i,
      ]);
    }
    await tx.run("DELETE FROM merchant_rules WHERE match_type = 'exact' AND pattern = ?", [id]);
    await tx.run(
      "UPDATE transactions SET category_source = 'user' WHERE merchant_key = ? AND category_source = 'rule'",
      [id],
    );
  });
}

/**
 * A merchant of different categories: its categories (live ones) in the saved order — the first is the primary one —
 * with how many of its purchases / payments each has. What its page, its operations and its notifications show.
 */
export async function merchantCategories(
  id: string,
  limit = 10,
): Promise<Array<{ id: number; name: string; emoji: string | null; type_name: string | null; n: number }>> {
  const db = await getDb();
  return db.all(
    `SELECT c.id, c.name, c.emoji, ct.name AS type_name,
        (SELECT count(*) FROM transactions t WHERE t.merchant_key = mc.merchant_key AND t.category_id = c.id AND t.kind IN ${KINDS}) AS n
      FROM merchant_categories mc
      JOIN categories c ON c.id = mc.category_id AND c.deleted_at IS NULL
      LEFT JOIN category_types ct ON ct.id = c.type_id
      WHERE mc.merchant_key = ?
      ORDER BY mc.position, c.id LIMIT ?`,
    [id, limit],
  );
}

/** The list, in this order: position 0 is the primary category. Replaces whatever the list was. */
export async function replaceMerchantCategories(id: string, ids: number[]) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM merchant_categories WHERE merchant_key = ?', [id]);
    for (let i = 0; i < ids.length; i++) {
      await tx.run('INSERT INTO merchant_categories (merchant_key, category_id, position) VALUES (?, ?, ?)', [
        id,
        ids[i],
        i,
      ]);
    }
  });
}

/** Adds a category at the end of a merchant's list (by hand in its card). */
export async function addMerchantCategory(id: string, categoryId: number) {
  const db = await getDb();
  await db.run(
    `INSERT OR IGNORE INTO merchant_categories (merchant_key, category_id, position)
      VALUES (?, ?, (SELECT coalesce(max(position), -1) + 1 FROM merchant_categories WHERE merchant_key = ?))`,
    [id, categoryId, id],
  );
}

/** Takes a category off a merchant's list: no longer offered (until picked for one of its operations again). */
export async function removeMerchantCategory(id: string, categoryId: number) {
  const db = await getDb();
  await db.run('DELETE FROM merchant_categories WHERE merchant_key = ? AND category_id = ?', [id, categoryId]);
}

/**
 * What giving several merchants one category changes: their operations that follow them (not the manual choices)
 * whose category isn't it yet — count, and per currency the total, the biggest first.
 */
export async function merchantsCategoryPreview(
  keys: string[],
  categoryId: number,
): Promise<{ count: number; totals: Array<{ currency: string; amount_minor: number }> }> {
  const sums = new Map<string, number>();
  let count = 0;
  for (const k of keys) {
    for (const t of await categoryChangeTotals(k, categoryId)) {
      count += t.n;
      sums.set(t.currency, (sums.get(t.currency) ?? 0) + t.amount_minor);
    }
  }
  return {
    count,
    totals: [...sums]
      .map(([currency, amount_minor]) => ({ currency, amount_minor }))
      .sort((a, b) => b.amount_minor - a.amount_minor),
  };
}

/** One category for several merchants (see setMerchantCategory): their new and following operations get it. */
export async function setMerchantsCategory(keys: string[], categoryId: number) {
  await (
    await getDb()
  ).transaction(async (db) => {
    for (const k of keys) await writeMerchantCategory(db, k, categoryId, 'change');
  });
}

/**
 * Deletes merchants: their operations stay with their categories but without a merchant (a category one had from
 * the merchant becomes its own, as if picked by hand, so nothing moves in the stats); the merchants' categories go.
 * A new SMS from a deleted shop creates the merchant again. Returns how many operations lost their merchant.
 */
export async function deleteMerchants(keys: string[]): Promise<number> {
  if (keys.length === 0) return 0;
  const db = await getDb();
  let changed = 0;
  await db.transaction(async (tx) => {
    for (const key of keys) {
      const res = await tx.run(
        `UPDATE transactions SET merchant_key = NULL, raw_merchant = NULL, search_text = NULL,
            category_source = CASE WHEN category_id IS NULL THEN NULL ELSE 'user' END
          WHERE merchant_key = ?`,
        [key],
      );
      changed += res.changes;
      await tx.run("DELETE FROM merchant_rules WHERE match_type = 'exact' AND pattern = ?", [key]);
      await tx.run('DELETE FROM mixed_merchants WHERE merchant_key = ?', [key]);
      await tx.run('DELETE FROM merchant_categories WHERE merchant_key = ?', [key]);
    }
  });
  return changed;
}
