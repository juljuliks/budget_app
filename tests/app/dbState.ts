// What the database holds, for a round trip: an action and its way back must leave it as it was
// (`expect(await dbState()).toEqual(before)`).
import { getDb } from '../../src/db';

/** Not what the user did: rates loaded, how often a category is picked (the order of the pickers). */
const SKIP_TABLES = new Set(['fx_rates', 'category_usage']);
/** When a row was written or opened, not what it holds. */
const SKIP_COLUMNS = new Set(['created_at', 'seen_at']);

/**
 * Every table's rows (sorted, so the order they were written in doesn't matter), without the times they were written
 * or opened. `tables` — only these; `ignore` — also without these columns (`'merchant_rules.id'`: a rule written anew)
 * or these app_settings keys (`'app_settings:hint_used'`: a hint seen on the way).
 */
export async function dbState(opts: { tables?: string[]; ignore?: string[] } = {}) {
  const db = await getDb();
  const ignore = new Set(opts.ignore ?? []);
  const names = (
    await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
  )
    .map((t) => t.name)
    .filter((n) => !SKIP_TABLES.has(n) && (!opts.tables || opts.tables.includes(n)));
  const state: Record<string, string[]> = {};
  for (const name of names) {
    const rows = await db.all<Record<string, unknown>>(`SELECT * FROM "${name}"`);
    state[name] = rows
      .filter((r) => !(name === 'app_settings' && ignore.has(`app_settings:${String(r.key)}`)))
      .map((r) =>
        JSON.stringify(
          Object.fromEntries(Object.entries(r).filter(([c]) => !SKIP_COLUMNS.has(c) && !ignore.has(`${name}.${c}`))),
        ),
      )
      .sort();
  }
  return state;
}
