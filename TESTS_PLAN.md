# План: тесты рядом с кодом

Согласовано 6 декабря 2026. Цель — тест лежит рядом с кодом, который он проверяет, и сам запускается, когда этот код
меняется. Что и каким тестом покрывать, пороги покрытия — [ARCHITECTURE.md](ARCHITECTURE.md) «Тесты» (уже записано).

**Статус (6 декабря 2026): шаги 1–3 сделаны** (не закоммичено); источник правды теперь — ARCHITECTURE.md «Тесты» и
tests/README.md. Отличия от плана, найденные по ходу:

- граф импортов — по именам: через `index.ts` (`export *`) — только в файл нужного имени, `import type` не считается;
  иначе seed'ы связывали каждый сценарий со всем `db/plans`;
- сценарий в ядре (`db`, `ingest`, `stats`…) доходит только до файлов функций, которые вызывает его интерфейс: ядро
  связано внутри модулями, и правка в `db/plans` запускала бы почти все сценарии; глубже ядро проверяют его тесты;
- seed'ы и хелперы `tests/` в сценарии — сами (их правка запускает сценарии), без их импортов;
- шиты и страницы, открытые через `sheets.ts` (рисует `src/app`), — в строке `// covers:` сценария (59 файлов
  интерфейса иначе не доставались ни одному сценарию); проверка — `--orphans`;
- правка только комментариев тестов не запускает; один и тот же красный отчёт хук повторяет не больше трёх раз.

**Когда начинать.** После коммита текущей фичи плана (`db/plans/skips.ts`, `savingsSection`, `plan.test.tsx`): перенос
не смешивается с чужой работой. Перед началом — `git fetch` и `git pull --rebase`.

**Правило шагов.** Каждый шаг — отдельный коммит (коммит и пуш — по «пуш»), поведение приложения не меняется
(«No behavior change»). Перед коммитом: `npx tsc --noEmit -p .`, `npm run lint`, весь `npm test` (агент `test-runner`).

---

## Решения

| # | Решение |
|---|---|
| 1 | Два вида тестов. **Модульный** — одна функция, модуль или компонент кита: `X.test.ts` / `X.test.tsx` рядом с `X.ts` / `X.tsx`. **Сценарий** — путь пользователя по всему `<App />`: `<тема>.screen.test.tsx` в папке экрана, с которого он начинается. Maestro — сценарии на устройстве, остаются в `tests/e2e/` |
| 2 | Все тесты Jest — в `src/` (и `eslint-rules/`). В `tests/` остаётся общее: хелперы, seed'ы, фикстуры, план кейсов, Maestro |
| 3 | Тест запускается, если изменённый файл входит в «его код». Модульный — файлы, которые он импортирует (напрямую и дальше). Сценарий — файлы его папки и всё, что они импортируют, но не через `src/app`. Сценарии из `src/app/` — только при изменениях в `src/app/` и в CI |
| 4 | Запуск — хук Claude Code `Stop` в конце хода: тесты изменённого кода и покрытие изменённых файлов; упало — ход продолжается с отчётом |
| 5 | Покрытие изменённого файла — по порогам ARCHITECTURE.md «Тесты» (логика 90 / 80, компоненты и хуки 80 / 70) |

## Имена тестов

- `X.test.ts` — тест модуля `X.ts`; тест папки-модуля (`db/plans/`, `db/transactions/`) — `<папка>.test.ts` в ней.
- Несколько тестов одного модуля — `X.<тема>.test.ts` (`tbc.realSamples.test.ts`).
- Сценарий — `<тема>.screen.test.tsx`; только в корне папки экрана `src/screens/<экран>/`, в `src/app/`, `src/ingest/`,
  `src/notifications/`.
- Первая часть имени модульного теста — соседний файл или папка; иначе это не модульный тест (правило линта, шаг 2).

---

## Раскладка

### Логика: `tests/logic/` → рядом с модулем

| Было (`tests/logic/`) | Стало |
|---|---|
| `appUpdate` | `src/update/releases.test.ts` |
| `atomicWrites` | `src/categorize/assign.atomic.test.ts` |
| `backup` | `src/backup/backup.test.ts` |
| `balance` | `src/db/balance.test.ts` |
| `banks` | `src/db/banks.test.ts` |
| `budgetBySection` | `src/screens/stats/month/model/budgetBySection.test.ts` |
| `budgetForm` | `src/screens/stats/plan/model/budgetForm.test.ts` |
| `categories` | `src/db/categories/categories.test.ts` |
| `categoryDeletion` | `src/db/categoryDeletion.test.ts` |
| `categoryKind` | `src/db/plans/categoryKind.test.ts` |
| `chooseList` | `src/entities/category/model/chooseList.test.ts` |
| `closePayments` | `src/db/plans/closePayments.test.ts` |
| `colors` | `src/domain/colors.test.ts` |
| `contrast` | `src/shared/theme/theme.contrast.test.ts` |
| `crashText` | `src/native/crashText.test.ts` |
| `dateRange` | `src/shared/lib/dateRange.test.ts` |
| `dates` | `src/shared/lib/dates.test.ts` |
| `eslintRules` | `eslint-rules/rules.test.ts` |
| `filters` | `src/db/transactions/filter.test.ts` |
| `fundForecast` | `src/db/plans/fundForecast.test.ts` |
| `fundForecastText` | `src/features/fund/model/forecastText.test.ts` |
| `funds` | `src/db/plans/funds.test.ts` |
| `fx` | `src/db/fx.test.ts` |
| `hash` | `src/ingest/hash.test.ts` |
| `hiddenText` | `src/screens/stats/model/hiddenText.test.ts` |
| `historySavings` | `src/screens/stats/history/model/savings.test.ts` |
| `historyYears` | `src/screens/stats/history/model/yearMonths.test.ts` |
| `impulse` | `src/db/impulse.test.ts` |
| `impulseCalendar` | `src/entities/transaction/model/impulseCalendarView.test.ts` |
| `inboxImport` | `src/importer/inboxImport.test.ts` |
| `limitAlerts` | `src/notifications/limitAlerts.test.ts` |
| `lockTiming` | `src/features/app-lock/model/lockTiming.test.ts` |
| `merchants` | `src/db/merchants/merchants.test.ts` |
| `mergeCategories` | `src/db/mergeCategories.test.ts` |
| `messageTemplates` | `src/parsers/template.test.ts` |
| `migrations` | `src/db/migrations/migrations.test.ts` |
| `money` | `src/shared/lib/money.test.ts` |
| `monthClose` | `src/db/plans/close.test.ts` |
| `monthPace` | `src/screens/stats/month/model/monthPace.test.ts` |
| `norms` | `src/stats/norms.test.ts` |
| `parserEdgeCases` | `src/parsers/tbc.edgeCases.test.ts` |
| `parsers` | `src/parsers/tbc.test.ts` |
| `paymentSaving` | `src/db/recurring/saving.test.ts` |
| `paymentSchedule` | `src/db/recurring/schedule.test.ts` |
| `paymentTexts` | `src/features/recurring-payments/texts.test.ts` |
| `periodText` | `src/screens/stats/period/model/periodText.test.ts` |
| `planSkips` | `src/db/plans/skips.test.ts` |
| `planView` | `src/screens/stats/plan/model/planView.test.ts` |
| `plans` | `src/db/plans/plans.test.ts` |
| `pressMenu` | `src/shared/lib/pressMenu.test.ts` |
| `realSamples` | `src/parsers/tbc.realSamples.test.ts` |
| `recurringNote` | `src/screens/stats/month/model/recurringNote.test.ts` |
| `recurringPayments` | `src/db/recurring/recurring.test.ts` |
| `refunds` | `src/db/refunds.test.ts` |
| `regularPayments` | `src/db/plans/regular.test.ts` |
| `remoteTemplates` | `src/parsers/remoteTemplates.test.ts` |
| `report` | `src/db/report.test.ts` |
| `reportView` | `src/features/month-report/model/reportView.test.ts` |
| `reportWindow` | `src/stats/reportWindow.test.ts` |
| `savingsLess` | `src/screens/stats/plan/model/savingsLess.test.ts` |
| `savingsSection` | `src/screens/stats/month/model/savingsSection.test.ts` |
| `screenTexts` | делится: `src/features/add-transaction/model/dayLabel.test.ts`, `src/screens/merchants/model/activity.test.ts` |
| `smsFlow` | `src/native/SmsBackgroundTask.test.ts` |
| `spending` | `src/db/spending.test.ts` |
| `splitDraft` | `src/features/transaction-edit/model/splitDraft.test.ts` |
| `splitTransactions` | `src/db/parts.test.ts` |
| `statsQueries` | `src/db/plans/stats.queries.test.ts` |
| `summaries` | `src/db/merchants/merchants.summaries.test.ts` |
| `summaryGroups` | `src/entities/plan/model/summaryGroups.test.ts` |
| `topUp` | `src/db/categoryTypes.test.ts` |
| `transaction` | `src/db/transaction.test.ts` |
| `transactionGroups` | `src/screens/operations/model/groups.test.ts` |
| `transactions` | `src/db/transactions/transactions.test.ts` |
| `trendKind` | `src/stats/trendKind.test.ts` |
| `trends` | `src/stats/trends.test.ts` |
| `unparsed` | `src/ingest/byTemplate.test.ts` |
| `unplanned` | `src/entities/plan/model/unplanned.test.ts` |
| `yearReport` | `src/db/yearReport.test.ts` |
| `yearView` | `src/features/month-report/model/yearView.test.ts` |

Тест, добавленный в `tests/logic/` до начала переноса, — по тому же правилу (имя модуля, рядом с ним).

### Экраны: `tests/screens/` → сценарии в `src/`

| Куда | Было (`tests/screens/*.test.tsx`) → стало (`*.screen.test.tsx`) |
|---|---|
| `src/screens/operations/` | `operationsList` → `list`, `operationsFind` → `find`, `operationsSelect` → `select`, `categoryDelete`, `incoming` |
| `src/screens/operation/` | `transactionSheet` → `operation` |
| `src/screens/merchants/` | `merchants` |
| `src/screens/categories/` | `categories` |
| `src/screens/stats/` | `stats`, `plan`, `funds`, `monthClose`, `recurringPayments`, `trends`, `trendKinds` |
| `src/screens/month-report/` | `report`, `impulse` |
| `src/screens/messages/` | `messages` |
| `src/screens/banks/` | `banks` |
| `src/screens/settings/` | `backup`, `lock`, `appUpdate` |
| `src/screens/catalog/` | `catalog` — часть «Компоненты» из `components.test.tsx` |
| `src/shared/ui/` | `Banner.test.tsx` (с `ModeBanner`), `Empty.test.tsx`, `TextField.test.tsx`, `AmountRow.test.tsx` — модульные, из `components.test.tsx` |
| `src/ingest/` | `sms` |
| `src/notifications/` | `notifications` |
| `src/app/` | `smoke`, `a11y`, `renders`, `failures` |

### Что остаётся в `tests/`

| Было | Стало |
|---|---|
| `tests/screens/app.tsx`, `setup.ts`, `afterEnv.ts`, `renders.ts` | `tests/app/` — хелперы сценариев (`openApp`, `tap`, `countRenders`), «сегодня» 15.10.2026 |
| `tests/screens/plan/N-*.md` | `tests/plan/N-*.md` |
| `tests/helpers.ts`, `tests/fixtures/`, `tests/e2e/` | без изменений |
| `tests/logic/`, `tests/screens/` | удаляются (пустые) |

В тестах — алиас `@tests/` (`@tests/helpers`, `@tests/app/app`, `@tests/e2e/seeds`, `@tests/fixtures/…`) вместо
`../`; код приложения — через `@/`.

---

## Шаг 1. Перенос (один коммит)

1. Замерить «до»: `npx jest --listTests | wc -l` и число тестов в итоге полного прогона (`Tests: N passed`).
2. `git mv` по таблицам выше; `components.test.tsx` и `screenTexts.test.ts` поделить по описаниям (`describe`).
3. Скриптом переписать импорты: `../../src/X` → `@/X`, `../helpers` → `@tests/helpers`, `../fixtures/` →
   `@tests/fixtures/`, `./app` → `@tests/app/app`, `../e2e/seeds` → `@tests/e2e/seeds`.
4. `jest.config.js` — два проекта по расширению:
   - `logic`: `src/**/*.test.ts`, `eslint-rules/**/*.test.ts` (ts-jest, Node);
   - `ui`: `src/**/*.test.tsx` (пресет RN, `setupFiles` / `setupFilesAfterEnv` из `tests/app/`, подмена `driver`);
   - оба: `moduleNameMapper` для `@tests/`; `collectCoverageFrom` — без `**/*.test.*`.
5. `tsconfig.json` — `paths` `@tests/*` → `tests/*`.
6. `eslint.config.js` — к `*.test.{ts,tsx}` в `src/` не применять размеры, слои и strict-TS (`STRICT`); остальное
   (prettier-формат, хуки) — как у кода.
7. `knip.jsonc` — проверить, что тесты в `src/` видны как entry (плагин jest берёт `testMatch`), `@tests/` не мёртвый.
8. CI (`android-release.yml`): `npx jest --shard` берёт оба проекта — проверить, что шарды нашли все файлы.
9. Документы, чтобы ни одна ссылка не вела в старые пути:
   - `ARCHITECTURE.md`: «Тесты» — пути, имена, два вида; строки про `statsQueries`, `contrast`, `renders`, `a11y`;
   - `CLAUDE.md`: «Команды», «Тесты» (где лежат, хелперы `@tests/app`, `--selectProjects logic` / `ui`);
   - `tests/README.md`: «Что где лежит», таблица «Какой кейс где проверяется» (все `logic/…`, `*.test.tsx`);
   - `tests/plan/*.md` — ссылки на файлы тестов; `README.md` «Где что»;
   - скиллы `finish`, `architecture`, `maestro`; агент `test-runner` (пути, проекты).
10. Проверка «после»: столько же файлов (плюс поделённые) и то же число тестов, всё зелёное; `tsc`, `lint`, `knip`,
    `npm run format:check`; release-сборка не тянет тесты (`npm run emulator`, приложение стартует).

## Шаг 2. Правило линта `app/test-placement`

В `eslint-rules/`, с тестом в `eslint-rules/rules.test.ts`:

- модульный тест: первая часть имени — соседний файл (`X.ts`, `X.tsx`) или папка, в которой он лежит;
- `*.screen.test.tsx` — только в корне `src/screens/<экран>/`, в `src/app/`, `src/ingest/`, `src/notifications/`;
- код приложения не импортирует `*.test.*` и `@tests/`;
- в `tests/` нет `*.test.ts(x)` (кроме Maestro-скриптов в `tests/e2e/`).

## Шаг 3. Запуск по изменениям: скрипт и хук

**`scripts/related-tests.mjs`** (`npm run test:related`):

1. Изменённые файлы: `git diff --name-only HEAD` + неотслеживаемые (`git ls-files --others --exclude-standard`) в
   `src/`, `eslint-rules/`, `tests/` (общие хелперы и seed'ы).
2. Граф импортов `src/` (свой разбор `import` / `require`: `@/`, `@tests/`, относительные, `index.ts`, `.native` не
   брать).
3. Отбор: модульный тест — если изменённый файл в замыкании его импортов; сценарий — если изменённый файл в его папке
   или в замыкании импортов файлов папки (без `src/app`); сценарии `src/app/` — только при изменениях в `src/app/`;
   изменён сам тест, `tests/app/*` или seed — тесты, которые его импортируют.
4. Запуск: `npx jest <тесты> --maxWorkers=2 --coverage --collectCoverageFrom=<изменённые .ts/.tsx src, кроме тестов>
   --coverageReporters=json-summary --coverageThreshold='{}'`.
5. Покрытие: каждый изменённый файл — по порогам ARCHITECTURE.md «Тесты» (вид файла по пути: логика — `model/*.ts` без
   `use*`, `shared/lib`, `domain/`, `parsers/`, `stats/`, `categorize/`, `db/`, `ingest/`, `commands.ts`; компоненты и
   хуки — `.tsx`, `use*.ts`; не проверяются — `index.ts`, типы, стили, `texts.ts`, `native/`).
6. Вывод — только упавшее: имя теста и первая строка ошибки; файлы ниже порога — `% строк / % веток` и непокрытые
   строки. Всё прошло — одна строка.
7. Кэш: хеш содержимого изменённых файлов в `.claude/related-tests.cache` (в `.gitignore`); не изменилось с прошлого
   зелёного прогона — не запускать.

**Хук** в `.claude/settings.json`, событие `Stop` (скилл `update-config`): `node scripts/related-tests.mjs --hook`,
тайм-аут 600 с. Во входе `stop_hook_active: true` — выход 0 (не зацикливаться); упало или ниже порога — код 2 и отчёт в
stderr: Claude получает его и продолжает ход. Изменений в `src/` нет — выход 0 сразу.

Проверить: правка в `db/plans/regular.ts` запускает `regular.test.ts`, сценарии `src/screens/stats/` и не запускает
`src/screens/merchants/`; правка в `shared/lib/format.ts` — почти все сценарии (около 100 с, ожидаемо); правка в
`src/app/MainTabs.tsx` — сценарии `src/app/`; файл без теста ниже порога — отчёт с номерами строк.

## Шаг 4. Память и итог

- Память `tests-affected-only` и `tests-colocation-plan` — пути и команды по новому устройству.
- Этот план удалить (ARCHITECTURE.md «Тесты» и tests/README.md — источник правды) или оставить с отметкой «готово».

## Риски

- **Чужие незакоммиченные правки** тоже попадают в `git diff` и запускают свои тесты; красный прогон из-за чужой
  работы хук покажет — разбираться, чьё, а не чинить молча.
- **Правка в `shared/`** запускает почти все сценарии — ход дольше на ~100 с. Станет мешать — для `shared/` только
  модульные тесты, сценарии — в CI.
- **Перенос и параллельные сессии**: другие сессии пишут тесты в `tests/logic/` по старым правилам — перед коммитом
  шага 1 `git pull --rebase` и перенести пришедшие.
