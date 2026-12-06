# Budget — заметки для Claude

Личный бюджет на Android: React Native 0.88 (новая архитектура) + TypeScript, SQLite на устройстве, notifee, react-navigation; Kotlin —
приём SMS и пушей банка TBC. Описание и карта папок — [README.md](README.md), термины интерфейса — [GLOSSARY.md](GLOSSARY.md).

## Правила работы

- Отвечать по-русски. Код, комментарии и сообщения коммитов — по-английски, в стиле соседнего кода.
- Коммитить и пушить только по просьбе («пуш»).
- Начало работы (первый запрос в сессии или после паузы) — сначала `git fetch` и, если `origin/main` впереди,
  `git pull --rebase --autostash`: в репозиторий пушат и из других сессий. Конфликт — разобрать и сказать, что пришло.
- На телефон (USB, serial `00021157R000924`) приложение не ставить — только дать команду `adb -s 00021157R000924 install -r …`.
  Эмулятор (`emulator-5554`, AVD `budget_pixel`) — можно.
- Никогда не удалять приложение (`adb uninstall`, `pm clear`): пропадут данные — только `install -r`.
- Пользователь правит код между ходами: перед правкой перечитывать файл.
- Тексты интерфейса — по GLOSSARY.md (одно слово на одно понятие).
- Код в `src/` — по [ARCHITECTURE.md](ARCHITECTURE.md) (слои FSD-lite, импорты вниз, файл ≤ 250 строк): перед новым
  файлом, компонентом или переносом — скилл `architecture`. Проверка — `npm run lint` (ошибка — и релиз не соберётся).
- Новый компонент — только если похожего нет: сначала поискать в `src/shared/ui` и в соседних слайсах (поле даты, чипы,
  шит, строка с суммой) и взять или обобщить его; в дизайне — рисовать существующими компонентами, как они выглядят.
- После любой фичи, фикса или смены текстов, до слов «готово» — скилл `finish`: глоссарий, IMPROVEMENTS.md, README,
  план тестов и тесты, архитектура. Публичная документация — отдельно, скилл `public-docs` (по просьбе).
- Дизайн («нарисуй») — только на основе скринов настоящих экранов: сначала снять затронутые экраны с эмулятора
  (`adb -s emulator-5554 exec-out screencap -p`; заблокировано — `adb emu finger touch 1`) и повторять их вид
  (шрифт, отступы, чипы, шиты, формат сумм, категории с разделом), а не рисовать по теме из кода. Холст — 412×892.

## Команды

```sh
npm test                                        # весь Jest (~100 с): logic + ui
npx jest --selectProjects logic                 # логика: *.test.ts — парсер, база, план, отчёт (ts-jest, node)
npx jest src/screens/stats -t "5.1"             # папка / файл / кейсы раздела (путь — не после --selectProjects)
npm run test:related                            # тесты изменённого кода и его покрытие (хук Stop — сам в конце хода)
npx tsc --noEmit -p .                           # типы
npm run lint                                    # ESLint: размеры файлов и границы слоёв (ARCHITECTURE.md)
npm run format                                  # Prettier — перед коммитом (CI проверяет format:check)
npm run emulator                                # release-сборка и установка на эмулятор (JDK 17 сам)
tests/e2e/run.sh [flow ...]                     # Maestro на эмуляторе — см. скилл maestro
```

Gradle — только JDK 17: `JAVA_HOME=$(/usr/libexec/java_home -v 17)` (по умолчанию в системе Java 27).
Длинные прогоны тестов — через агента `test-runner`: он вернёт только упавшие. Хук `Stop` в конце хода сам гоняет
тесты изменённого кода и проверяет его покрытие (ARCHITECTURE.md «Тесты»); его отчёт — исправить или сказать, почему нет.

## Тесты

- Тесты — рядом с кодом (ARCHITECTURE.md «Тесты»): модульный `X.test.ts(x)` возле `X.ts(x)`, сценарий
  `<тема>.screen.test.tsx` в папке экрана, с которого он начинается. В `tests/` — план, хелперы, seed'ы, фикстуры,
  Maestro; что где и карта покрытия — [tests/README.md](tests/README.md). Общее из `tests/` — через `@tests/`.
- Кейсы плана по разделам: для Jest — `tests/plan/N-*.md`, на устройстве — `tests/e2e/plan/N-*.md`; какой
  кейс в каком файле теста — карта в tests/README.md. Читать только нужный раздел.
- **Сценарии** (`*.screen.test.tsx`, проект `ui`): весь `<App />` через RNTL на SQLite в памяти (better-sqlite3,
  `driver` замаплен на `src/db/driver.ts`). «Сегодня» — чт 15.10.2026 12:00, время идёт (`tests/app/setup.ts`).
  `console.error` в тесте — провал. Списки без виртуализации.
- Хелперы в `tests/app/app.tsx` (`@tests/app/app`): `openApp(seed)`, `tap(text | /re/ | '#testId')` — ждёт элемент и ищет в
  верхнем открытом BottomSheet, `longPress`, `rowOf`, `scrollTo(testId, text)`, `openSettings`, `toggleSwitch`, `texts()`,
  `countRenders(action)` — сколько раз какой компонент перерисовался.
- Seed'ы общие с Maestro: `tests/e2e/seeds.ts` (`base`, `empty`, `ops`, `planned`, `autoCategory`, `buy`, `rule`,
  `category`, `on`, `at`, `daysAgo`, `done()`).
- Проверки — по тексту; testID — только для неоднозначных тапов. Перед ₾ — неразрывный пробел; тост ошибки
  начинается с «⚠️  ».
- Maestro — только то, что Jest не может: приём SMS ресивером, импорт входящих и разрешения, уведомления в шторке.

## Где что

- `src/screens/operations/` — вкладка «Операции»: экран из хуков (`model/`: список, выбор, массовая категория, маршрут,
  вкладка) и частей (`parts/`); фильтры — `src/features/operations-filters/`, разбор при удалении категории —
  `src/features/category-delete/` (`useSortOut`).
- `src/shared/navigation/leaveGuard.ts` — вопрос перед уходом с экрана (разбор категории): таб-бар, шестерёнка, стрелка дня.
- `src/db/` — миграции и запросы; `src/db/report.ts` — отчёт (только для месяцев с планом, `hasMonthPlan`).
- `src/db/spending.ts` — что считается тратой (категории и мерчанта): запросы берут правило отсюда, не пишут своё.
- `android/app/src/main/java/com/budgetapp/` — `SmsReceiver`, `BankPushListener` (пакет с «tbc», title + text → парсер SMS).
