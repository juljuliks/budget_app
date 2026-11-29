// Device driver. Uses the SQLite bundled with op-sqlite, so SQL features (e.g. ON CONFLICT DO UPDATE) don't depend on
// the Android version. The file stays where react-native-quick-sqlite (before RN 0.88) kept it: the app's files dir.
import { ANDROID_FILES_PATH, open } from '@op-engineering/op-sqlite';
import { Db, SqlParam } from './types';
import { serialized } from './transaction';

export function openDatabase(name = 'app.db'): Db {
  const conn = open({ name, location: ANDROID_FILES_PATH as string });
  // Explicitly off (SQLite default) to match the Node driver; see driver.ts
  conn.executeSync('PRAGMA foreign_keys = OFF');
  const run = async (sql: string, params: SqlParam[] = []) => {
    const res = await conn.execute(sql, params);
    return { changes: res.rowsAffected, lastInsertRowid: res.insertId ?? 0 };
  };
  const all = async (sql: string, params: SqlParam[] = []): Promise<unknown[]> =>
    (await conn.execute(sql, params)).rows;

  return serialized({
    run,
    all,
    get: async (sql: string, params?: SqlParam[]): Promise<unknown> => (await all(sql, params))[0],
    close: () => conn.close(),
  });
}
