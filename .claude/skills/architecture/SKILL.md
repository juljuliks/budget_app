---
name: architecture
description: Where code goes in this app and how big it may get (FSD-lite layers, import direction, file-size limits, commands for writes) and how to split a long file. Use before creating, moving or splitting a file under src/, before adding a component, hook, screen or a write to the database, and when a lint error about layers or sizes comes up.
model: haiku
---

# Архитектура: куда класть и как не разрастаться

Источник правды — [ARCHITECTURE.md](../../../ARCHITECTURE.md) §1 (правила). Проверяет `npm run lint`
(`eslint.config.js`): в слоях интерфейса это ошибки, и с ними релиз в CI не соберётся.

## Перед тем как писать код

1. Определить слой по таблице «Куда класть» (ARCHITECTURE.md §1). Сомнение entity / feature: есть шаги,
   подтверждения или последствия для других данных → feature; простая форма своей сущности → entity. Нужно только
   одному экрану → `screens/*/parts`.
2. Проверить импорты: только вниз (`app → screens → features → entities → shared`), не из соседнего слайса,
   снаружи — только через `index.ts`, между слоями — через `@/`. Ядро (`db/`, `parsers/`, `notifications/`…) не
   импортирует React-слои. Нижнему слою нужно верхнее — проп-колбэк (`CategorySheet` → `onDelete`) или шит через
   `sheets.ts` (`openMerchant`, `openSettings`; рисует `app/ModalHost`), не импорт.
   Код без React — в свой домен ядра (`db/`, `domain/`, `ingest/`, `categorize/`, …, список — ARCHITECTURE.md §1);
   в корне `src` файлов нет. Хук над настройкой — `shared/settings`.
3. Запись в базу — команда слайса (`model/commands.ts`: запись + `emitTransactionsChanged`), не вызов из компонента.
4. Прикинуть размер: файл ≤ 250 строк кода, компонент/функция ≤ 120, хук ≤ 100. Подходит к пределу — делить сейчас.
5. Кнопка — только `shared/ui/Button` (`variant="primary" | "secondary" | "cancel" | "text"`, `danger`, `muted`,
   `size="small"`, `icon`; нажимаемое с одним `<Text>` — ошибка `app/text-button`),
   своей не рисовать; своя только круглая ＋ `PlusButton`. Плашка (предупреждение, предложение) — `shared/ui/Banner`
   (`tone`, `title`, `text`, `onPress` / `close` / `action`), свою коробку с фоном не рисовать. Поле ввода — `shared/ui/TextField` (`label`, `hint` / `error`, `amount`, `large`,
   `suffix` ₾, `right` — валюта), поиск — `SearchBar`; свой `TextInput` — ошибка `app/text-input`. Строка «значок · название · сумма» —
   `shared/ui/AmountRow`. У тапаемого — `accessibilityRole`, у значка — `accessibilityLabel` и `hitSlop` (меньше 44 pt с
   `hitSlop` — провал `src/app/a11y.screen.test.tsx`). Новый компонент или вариант `shared/ui` —
   кадр в каталоге «Компоненты» (`screens/catalog`, debug)
   (ARCHITECTURE.md §1, после страниц и шитов).
6. Расчёты — в `.ts` (`model/`) с тестом `X.test.ts` рядом; чем покрыть новый файл (свой тест или тест экрана) и пороги
   покрытия — ARCHITECTURE.md «Тесты»; тексты — в `texts.ts` и по GLOSSARY.md; вид — из темы:
   цвета `colors` (`colors.onAccent` для текста на акценте), размеры текста, отступы, радиусы — `shared/theme/tokens.ts`
   (`font.body`, `weight.semibold`, `space[12]`, `radius.md`, круг — `radius.pill`), литералы ловит `app/theme-tokens`; новый цвет текста или фон под ним — пара ≥ 4.5:1 в
   `src/shared/theme/theme.contrast.test.ts` (`faint` — не для текста); месяцы и дни недели — `shared/lib/dates.ts`, не новая копия.
7. Списки и статистика: строка длинного списка — `React.memo`, обработчики стабильные (`useStableCallback`); новый
   расчёт статистики — одной выборкой, не `periodStats` в цикле: бюджет запросов — `src/db/plans/stats.queries.test.ts`.
   Число перерисовок ключевых действий — пороги `MAX` в `src/app/renders.screen.test.tsx`: превысило — искать обработчик,
   созданный заново, или потерянный `memo` (в сообщении — самые частые компоненты).
8. Загрузка экрана: пока данных нет — `Loading`; `useLoadFailed`, упало — `<Loading failed onRetry={load} />`, не тост и
   не вечный спиннер; `Empty` — только когда данные пришли (не загружено — `null`, не `[]`). Ошибка действия — тост
   (`.catch(toastFailure(…))`), фоновая работа — в лог.

## Как делить длинный компонент

Так поделены операции, статистика, план, мерчанты (шаги 5–7 в ARCHITECTURE.md §2):

- **Данные** — хук `model/use<Name>Data.ts` (загрузка, `useLatestRequest`, подписка `onTransactionsChanged`).
- **Производное** — чистая функция `model/<name>View.ts`: из данных всё, что рисуют части (суммы, секции,
  форматтеры), в одном объекте; без React — с тестом `<name>View.test.ts` рядом.
- **Действия** — хук `model/use<Name>Actions.ts` или команды: вопросы `sheetAlert`, тосты, команды записи.
- **Части** — `parts/` (экран) или `ui/` (слайс): компонент на файл, общий `styles.ts` слайса.
- **Липкие заголовки**: `StickyScrollView` липнет только к своим `SectionHeader` среди детей и фрагментов. Секцию с
  заголовком пишут функцией, возвращающей фрагмент (`limitSections(v, h)`), не компонентом.
- **Поведение не менять**: переносить текст и условия дословно; `git mv` для перемещений; после каждого шага —
  `npx tsc --noEmit -p .`, нужные тесты, в конце `npm test` через агента `test-runner`; затронуты SMS, уведомления
  или импорт — ещё e2e (`tests/e2e/run.sh`, скилл `maestro`).

## Проверка при `finish`

`npm run lint` — ни ошибок, ни предупреждений. Модуль подходит к 250 строкам — делить на папку с `index.ts`,
реэкспортирующим части (как `db/plans/`, `db/transactions/`): импорты снаружи не меняются. Новая миграция —
в конец последнего файла `db/migrations/steps-*-on.ts` (подходит к 250 строкам — новый файл, его
массив — в `db/migrations/index.ts`).
