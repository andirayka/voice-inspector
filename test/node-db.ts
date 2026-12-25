// expo-sqlite's methods on top of node:sqlite, so Node runs the same store code as the app.
import { DatabaseSync } from 'node:sqlite';
import type { Db } from '../src/store/index.ts';

export function nodeDb(db: DatabaseSync): Db {
  return {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
    getAllAsync: async <T>(sql: string, ...params: (string | null)[]) => db.prepare(sql).all(...params) as T[],
    getFirstAsync: async <T>(sql: string, ...params: (string | null)[]) =>
      (db.prepare(sql).get(...params) as T | undefined) ?? null,
    async withTransactionAsync(task) {
      db.exec('BEGIN');
      try {
        await task();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
