# Core UI Kit — DS-документация

**Тема:** форм-контролы и инпуты · **Аудитория:** продуктовые SaaS-команды · **Цель:** скорость релизов · **Роль:** Senior Product Designer · **Версия:** 1.0 (ядро)

---

## 0. Принципы

DS — это не библиотека картинок, а контракт между дизайном и кодом. Каждое решение ниже проверяется вопросом: **«уменьшит ли это время от макета до продакшена?»**

| Принцип | Правило | Эффект для скорости релизов |
|---|---|---|
| Токены — контракт | Компоненты используют только semantic/component-токены, hex-коды запрещены | Смена темы не требует правок компонентов |
| Состояния — часть компонента | Все состояния (hover, focus, invalid, disabled) зашиты в варианты | Никто не рисует ошибки «на месте» |
| Дефолты вместо вариантов | Один размер `md`, один стиль ошибки, один отступ | Меньше решений — быстрее ревью |
| Документация = код | Спека живёт рядом с репозиторием, версионируется вместе с ним | Не расходится с продом |

Цветовая система ядра: тёмная тема по умолчанию (тёмно-серый canvas, нежно-белый текст, лёгкое жидкое стекло) и светлая пара. Никакого неона: акцент — инверсия фона, состояние — прозрачность и контраст.

---

## 1. Токены

### 1.1 Иерархия

```
Primitive (сырые значения: neutral/500, #17191c)
  └─ Semantic (роли: color.bg.canvas, color.text.primary)
       └─ Component (точечные алиасы: cmp.input.border.focus)
```

Правило: компоненты **не** обращаются к primitive. Это позволяет переключать темы (dark/light) на уровне semantic-слоя.

### 1.2 Color

**Primitive**

| Токен | Dark | Light |
|---|---|---|
| neutral.950 | `#17191c` | `#f4f3f0` |
| neutral.50 | `#f2f1ed` | `#26282b` |
| neutral.400 | `#a4a7ac` | `#666a70` |
| glass.tint | `rgba(255,255,255,.08)` | `rgba(255,255,255,.62)` |

**Semantic**

| Токен | Dark | Light | Где применяется |
|---|---|---|---|
| `color.bg.canvas` | `#17191c` | `#f4f3f0` | фон страницы |
| `color.surface.glass` | white 8% + blur 22 | white 62% + blur 22 | карточки, поповеры |
| `color.surface.glass.border` | white 13% | white 75% | границы стекла |
| `color.text.primary` | `#f2f1ed` | `#26282b` | заголовки, значения |
| `color.text.secondary` | `#a4a7ac` | `#666a70` | подписи, help |
| `color.border.control` | white 10% | white 65% | инпуты, кнопки |
| `color.action.bg` | `#f2f1ed` | `#2b2e33` | primary-кнопка (инверсия) |
| `color.action.text` | `#1a1c1f` | `#f7f7f5` | текст на primary |
| `color.action.bg.hover` | `#ffffff` | `#1f2226` | hover primary |
| `color.focus.ring` | `#f2f1ed` | `#2b2e33` | focus-visible |
| `color.danger.text` | `#e0a9a2` | `#8f3f36` | ошибки |
| `color.danger.border` | `rgba(224,169,162,.55)` | `rgba(143,63,54,.45)` | граница invalid |
| `color.disabled.text` | white 35% | black 35% | disabled-текст |
| `color.disabled.bg` | white 4% | black 4% | disabled-фон |

**Component**

| Токен | Алиас |
|---|---|
| `cmp.input.bg.default` | `color.surface.glass` |
| `cmp.input.border.focus` | `color.focus.ring` |
| `cmp.input.border.invalid` | `color.danger.border` |
| `cmp.button.primary.bg.hover` | `color.action.bg.hover` |
| `cmp.checkbox.bg.checked` | `color.action.bg` |

Правило для формы: фон контрола — `surface.glass`, граница — `border.control`; focus всегда даёт 2px ring + 2px offset, invalid — danger-границу и текст ошибки, disabled — прозрачность текста, **не** opacity на весь контрол (иначе страдает контраст).

### 1.3 Typography

| Токен | Значение | Применение |
|---|---|---|
| `font.family.sans` | system stack (SF/Segoe/Roboto) | весь интерфейс |
| `font.size.xs` | 12 / 16 | help, error |
| `font.size.sm` | 13 / 18 | подписи кнопок |
| `font.size.md` | 15 / 22 | значения инпутов, body |
| `font.size.lg` | 17 / 24 | заголовки секций |
| `font.size.xl` | 22 / 26 | заголовок страницы |
| `font.weight.regular` | 400 | значения, help |
| `font.weight.medium` | 500 | label |
| `font.weight.semibold` | 600 | кнопки, заголовки |

Правило: label — medium, значение — regular, ошибка — regular + danger. Placeholder никогда не заменяет label.

### 1.4 Spacing

База — 4pt.

| Токен | px | Применение |
|---|---|---|
| `space.1` | 4 | иконка ↔ текст |
| `space.2` | 8 | label ↔ control |
| `space.3` | 12 | поле ↔ help |
| `space.4` | 16 | поле ↔ поле |
| `space.5` | 24 | секция ↔ секция |
| `space.6` | 32 | отступы карточек |
| `space.7` | 48 | внешние блоки |

Высота контрола `md` — 48px, внутренние отступы 14/16. Хит-зона — не меньше 44×44.

### 1.5 Radius

| Токен | px | Применение |
|---|---|---|
| `radius.sm` | 10 | бейджи, чипы |
| `radius.md` | 14 | инпуты, кнопки |
| `radius.lg` | 24 | карточки |
| `radius.pill` | 999 | переключатели темы, mini-кнопки |

### 1.6 Elevation и стекло

| Токен | Значение | Применение |
|---|---|---|
| `elevation.0` | без тени | инлайн-элементы |
| `elevation.1` | inset 0 1px 0 white/9 + 0 30px 60px -34px black/75 | карточки на стекле |
| `elevation.2` | 0 16px 30px -18px black/85 | primary-кнопка |
| `glass.blur` | 22px, saturate 135% | карточки |
| `glass.highlight` | radial white 10% сверху слева | блик стекла |

Тень — только мягкая, без цветных свечений. Focus ring — отдельный слой, а не тень.

### 1.7 Наименования

Формула: `{категория}.{роль}.{элемент}.{состояние}`

- `color.text.primary`
- `color.action.bg.hover`
- `space.2`
- `cmp.input.border.invalid`

Для проекта «с нуля»: 3 коллекции переменных — **Primitive → Semantic → Component**, режимы Light/Dark на semantic-слое, component-токены только как алиасы. Названия читаются как предложение — это ускоряет онбординг новых дизайнеров и разработчиков.

---

## 2. Компоненты ядра

Общая модель состояний: `default → hover → focus-visible → active → invalid → disabled → readonly`. Компонент обязан перечислить все применимые состояния в Figma и в коде; «состояние на месте» запрещено.

### 2.1 Field (обёртка формы)
- **Anatomy:** label → control slot → help text → error text; опционально optional-маркер.
- **States:** default, focused (передаёт ring контролу), invalid, disabled.
- **Props:** `label`, `hint`, `error`, `required`, `disabled`, `htmlFor`.
- **Usage:** всегда видимый label; error заменяет hint, не показывается одновременно с ним; один Field = один контрол.

### 2.2 Input (текстовое поле)
- **Anatomy:** контейнер, lead-иконка (опц.), input, trail-иконка (опц.).
- **States:** default, hover, focus-visible, filled, invalid, disabled, readonly.
- **Props:** `size` (md), `type`, `value`, `placeholder`, `invalid`, `disabled`, `readonly`, `leadingIcon`, `trailingIcon`, `autocomplete`.
- **Usage:** placeholder — пример, а не инструкция; высота 48px; одна строка — только Input, длинный текст — Textarea.

### 2.3 Textarea
- **Anatomy:** как Input + resize-ручка (только вертикально), опциональный счётчик символов.
- **States:** те же.
- **Props:** `rows` (min 3), `maxLength`, `autoGrow` (до 8 строк).
- **Usage:** мин. высота 96px; счётчик появляется при `maxLength`; автогров не должен ломать скролл страницы.

### 2.4 Select
- **Anatomy:** trigger (значение/placeholder + шеврон), меню, опция (label + галочка).
- **States:** default, open, focus, selected, invalid, disabled.
- **Props:** `options`, `value`, `placeholder`, `disabled`, `searchable` (v2).
- **Usage:** до 10 опций — статичное меню; больше — поиск; на мобильном допускается нативный select как fallback; меню закрывается по Escape и клику вне.

### 2.5 Checkbox
- **Anatomy:** бокс 20px, галочка, label, опциональный hint.
- **States:** unchecked, checked, indeterminate, focus, disabled, invalid.
- **Props:** `checked`, `indeterminate`, `disabled`, `label`.
- **Usage:** множественный выбор и согласия; для мгновенных настроек — Switch.

### 2.6 Switch
- **Anatomy:** трек 44×26, thumb 22, label.
- **States:** off, on, focus-visible, disabled, pending.
- **Props:** `checked`, `disabled`, `loading`.
- **Usage:** настройки с мгновенным эффектом; label описывает результат включения («Уведомления»), а не действие.

### 2.7 Button
- **Variants:** primary, secondary, ghost; размеры md (48) и sm (36).
- **States:** default, hover, active, focus-visible, disabled, loading.
- **Props:** `variant`, `size`, `loading`, `fullWidth`, `type`, `icon`.
- **Usage:** один primary на экран; loading сохраняет ширину и блокирует повторный клик; ghost — только для второстепенных действий.

---

## 3. Композиция и паттерны (Web SaaS)

**Правила композиции**
- Одна колонка, label сверху, help снизу; ширина полей — 100% контейнера до 480px.
- Поле ↔ поле — `space.4`, секция ↔ секция — `space.5`.
- Ряд действий: secondary слева, primary справа; на мобильном — primary сверху.
- Валидация: первый проход по blur, повторно — по input; при submit фокус на первом invalid-поле.
- Значения не сбрасываются при ошибке; кнопка submit не блокируется «на всякий случай», кроме необратимых действий.

**Паттерны**
- **Auth-форма:** email → password → primary «Войти» + ghost «Забыли пароль?».
- **Settings row:** label и help слева, Switch/Select справа, разделитель `color.border.control`.
- **Search/filter bar:** Input с lead-иконкой + Select фильтра + ghost «Сбросить».
- **Billing:** двухколоночная сетка на desktop, одна колонка на mobile; поля карты — Input с `inputmode="numeric"`.
- **API-key:** Input readonly с кнопкой копирования, ошибка создания — inline alert, не тост.

---

## 4. Accessibility (форм-контролы)

**Критерии**

| Требование | Реализация |
|---|---|
| Label связан с контролом | `<label for>` / `aria-labelledby`; placeholder не считается label |
| Ошибка доступна | `aria-invalid="true"` + `aria-describedby` на help/error; error — `role="alert"` |
| Обязательность | видимый маркер + `aria-required="true"` |
| Фокус видим | 2px ring, offset 2px, контраст ≥ 3:1 к фону |
| Хит-зона | ≥ 44×44 px |
| Клавиатура | Tab по порядку, Space/Enter активируют, Escape закрывает Select |
| Контраст | текст ≥ 4.5:1, границы контролов ≥ 3:1 |
| Масштаб | 200% zoom без потери контента |
| Reduced motion | отключать transform-анимации при `prefers-reduced-motion` |
| RTL | зеркалить иконки и отступы, не порядок полей |

**Do / Don't**
- ✅ Видимый label и понятный help. ❌ Label только в placeholder.
- ✅ Ошибка рядом с полем и в `aria-describedby`. ❌ Ошибка только тостом.
- ✅ Один primary-экшен. ❌ Две конкурирующие primary-кнопки.
- ✅ `disabled` + причина рядом. ❌ Disabled без объяснения.
- ✅ Native-семантика (`input`, `select`) где возможно. ❌ div с role="button" без клавиатуры.

**Edge-cases:** длинные label/ошибки (перенос, не обрезка); autofill и password-менеджеры (не ломать фон и цвет текста); IME-композиция (`compositionstart/end`); вставка больших значений; числовые поля и `inputmode`; async-валидация с гонкой ответов; скрытые label в поиске (sr-only); readonly vs disabled; RTL; 200% zoom; мобильная клавиатура, перекрывающая поле (scroll-padding).

---

## 5. Figma-библиотека

**Страницы**
1. `00 · Cover & Changelog`
2. `01 · Foundations` — цвет, типографика, сетка, иконки
3. `02 · Tokens` — коллекции переменных Primitive / Semantic / Component, режимы Light/Dark
4. `03 · Components` — Field, Input, Textarea, Select, Checkbox, Switch, Button
5. `04 · Patterns` — auth, settings, billing, search
6. `05 · Content` — тексты, ошибки, пустые состояния
7. `99 · Sandbox` — эксперименты, не публикуется

**Наименования**
- Компоненты: `DS / Input / Text`, `DS / Button / Primary`, `DS / Field / Default`.
- Варианты (properties): `State` (default/hover/focus/invalid/disabled/readonly), `Size` (md/sm), `Invalid` (true/false), `Disabled`, `Icon` (none/lead/trail).
- Переменные: `color/action/bg/hover`, `space/inset/md`, `radius/control`, `cmp/input/border/focus`.
- Публикация: semver-версии библиотеки, changelog на странице 00, политика deprecation (2 минорные версии).

---

## 6. Скорость релизов: definition of done

Компонент считается готовым, когда:

1. Все состояния из модели зашиты в варианты и в код (без локальных стилей).
2. Используются только semantic/component-токены.
3. Пройден чек-лист accessibility из раздела 4.
4. Есть anatomy, props и usage в этой документации.
5. Есть пример в паттернах SaaS и ссылка из changelog.

Итог: 7 компонентов ядра и фиксированные состояния закрывают большинство форм SaaS. Дизайнер собирает экран из готовых блоков, разработчик — из готовых вариантов; тема меняется на уровне токенов, а не макетов. Это и есть «скорость релизов» без потери качества.
