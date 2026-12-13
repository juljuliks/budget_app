# Базы старых версий

Базы, записанные кодом прошлой версии приложения: сценарий Maestro кладёт файл вместо базы приложения как есть
(`FIXTURES` в `../seed.ts`), текущая сборка переводит его на свою схему при запуске, `../verify.ts` проверяет, что ничего
не потерялось.

| Файл          | Версия, схема               | Что внутри                                                                                                                                                                                   | Сценарий        |
| ------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `v1.0.141.db` | v1.0.141, `user_version` 64 | seed `planned` той версии (31 операция октября — декабря 2026), копилка «Одежда» 600 ₾, подписка Netflix 30 ₾ каждый месяц, MEGAMART 50 ₾ с частью «Одежда» 20 ₾ и заметкой «носки и молоко» | `upgrade` (9.3) |

Даты в базе — дни, когда её сделали (декабрь 2026): со временем операции уходят ниже в списке, сценарий их докручивает.

## Как сделать такую базу

Кодом самой версии — в отдельной копии репозитория, не своим seed'ом (схема и запросы должны быть тогдашние):

```sh
git worktree add /tmp/old v1.0.141 && ln -s "$PWD/node_modules" /tmp/old/node_modules
# скрипт ниже — в /tmp/old/tests/e2e/oldSeed.ts; в /tmp/old/tests/e2e/tsconfig.json — "include" + "oldSeed.ts"
(cd /tmp/old && npx tsc -p tests/e2e && node dist-e2e/tests/e2e/oldSeed.js "$OLDPWD/tests/e2e/fixtures/v1.0.141.db")
git worktree remove --force /tmp/old
```

Скрипт для v1.0.141 (функции той версии: у `savePayment` период — число месяцев):

```ts
// The database of v1.0.141 for the "upgrade" flow: written by that version's own code.
import fs from 'fs';
import { openDatabase } from '../../src/db/driver';
import { closeDb, getDb, useDb } from '../../src/db';
import { setRatesFetcher } from '../../src/fx/nbg';
import { done, planned, category, buy, at } from './seeds';
import { currentYm, setFund } from '../../src/db/plans';
import { savePayment } from '../../src/db/recurring/writes';
import { splitTransaction } from '../../src/db/parts';

setRatesFetcher(async () => []);

async function main(out: string) {
  if (fs.existsSync(out)) fs.unlinkSync(out);
  await useDb(openDatabase(out));
  await planned();
  const db = await getDb();
  const clothes = await category('Одежда', '👕');
  const food = await category('Продукты', '🛒');
  const subs = await category('Подписки', '📺');
  const now = new Date();
  const due = new Date(now.getFullYear(), now.getMonth() + 3, 0);
  const key = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await setFund(currentYm(), clothes, { target_minor: 60000, currency: 'GEL', due: key(due), start_minor: 0 });
  await buy('NETFLIX.COM', 30, at(5, 10), subs);
  await savePayment({
    merchant_key: 'NETFLIX.COM',
    name: 'Netflix',
    amount_minor: 3000,
    currency: 'GEL',
    period: 1,
    due: key(new Date(now.getFullYear(), now.getMonth() + 1, 10)),
  });
  const id = await buy('MEGAMART', 50, at(2, 18), food);
  await splitTransaction(id, food, [{ category_id: clothes, amount_minor: 2000 }]);
  await db.run("UPDATE transactions SET note = 'носки и молоко' WHERE id = ?", [id]);
  await done();
  const v = await db.get<{ user_version: number }>('PRAGMA user_version');
  const n = await db.get<{ n: number }>('SELECT count(*) AS n FROM transactions');
  await closeDb();
  console.log(`v1.0.141 database: ${out}, schema ${v?.user_version}, ${n?.n} operations`);
}

main(process.argv[2] ?? 'old.db').catch((e) => {
  console.error(e);
  process.exit(1);
});
```
