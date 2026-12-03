# PROGRESS — Presidium

Обновлено: 2026-12-02. Восстановление после аварийного завершения — читать этот файл первым.

## Маршрут (7 этапов, не пропускать)

0. Аудит и очистка — **DONE**
1. Ядро мессенджера (MVP) — **IN WORK (хвост)**
2. Дизайн-система + Spatial-редизайн — не начинать до закрытия хвоста Phase 1
3. Медиа (оптимизация на клиенте)
4. Группы / звонки
5. AI (поздняя платная фича)
6. Масштабирование, свой Go-слой доставки

## Текущая позиция

- Задача **#19 DONE**: живая e2e-проверка edit/delete через основной чат — прогон 15 зелёный (1.1м),
  регрессия `auth-lifecycle` зелёная (3.4м), обе против production-сборки.
- Сделано: edit/delete вшиты в `web/app/page.tsx` (движок `engine.editMessage`/`engine.deleteMessage`);
  меню `web/components/message-actions.tsx` (для Matrix-событий — «Удалить для всех»); `npm run typecheck` — exit 0;
  спек `web/tests/e2e/message-edit-delete.spec.ts` добавлен в `testMatch` (`web/playwright.config.ts`).
- e2e-прогоны 1–9 падали ДО проверки edit/delete (устаревший сервер на :5173, холодные компиляции,
  медленный register). Окна `online()` расширены (240с/120с), `test.setTimeout` 720с. Критерии не менялись.
- **Прогоны 10–11 вскрыли два реальных бага продукта — оба исправлены:**
  1. Создание чата «висело»: `rememberDirectRoom` (`web/src/core/messaging/MatrixTransport.ts`) вызывал
     `setAccountData()`, который резолвится только на echo из `/sync` (до полного long-poll, 22–44с).
     Теперь `setAccountDataRaw` + локальная запись в store + `emit(ClientEvent.AccountData)` — как делает sync-handler SDK.
     Юнит-тест `transport.test.ts` обновлён под новый контракт (критерии те же), `npm test` 16/16.
  2. Один транзиентный 502 от Matrix-прокси обрывал весь логин SDK. В `web/app/%5Fmatrix/[...path]/route.ts`
     добавлен `fetchWithRetry` (3 попытки, backoff 150мс·2^n); `POST /createRoom` — 1 попытка (не идемпотентен).
  3. Прогон 13 вскрыл третий: жёсткий таймаут initial sync 30с в `MatrixTransport.waitForInitialSync`
     (`src/core/messaging/MatrixTransport.ts:661`) — на медленной сети/большом аккаунте вход падал с
     «Initial sync timed out». Поднят до 90с (остаётся ограниченным). Typecheck 0, `npm test` 16/16.
- Прогон 12 упал из-за моей ошибки планирования: pytest и e2e шли одновременно, на 2 ядрах CPU-голодание
  убило `POST /register` (35с таймаут aiohttp → 503). Tuwunel при этом здоров (3мс). Прогон 13 — отдельно, без параллельной нагрузки.
- Прогон 14 упал по среде, не по продукту: Next dev вытеснил маршруты под нехваткой памяти и перекомпилировал их
  на лету (`whoami 200 in 101s`, next.js: 100s), съев окно 240с. Фикс процесса: `npm run build` (production,
  без runtime-компиляции) + `npm run preview` (`next start` :5173), Playwright переиспользует его через `reuseExistingServer`.
  Сборка: compiled 2.1м, typecheck 2.4м, traces на HDD; `build=0`.
- **#20 DONE:** 4 неиспользуемых стаба удалены из ABC и MatrixTransport
  (`presidium/core/messaging/matrix_transport.py`: `edit_message`, `send_reaction`, `send_file`, `subscribe_conversation` —
  вызовов не было нигде). Гейты: mypy — clean; pytest — 12 passed. Ruff: 43 предсуществующих замечания по репо
  (api.py, auth.py, gateway.py, тесты), в тронутом файле — только старые I001/SIM117; новых нет. Ruff в CI не гейтится.
- Конфиг Playwright: screenshot/video → `off` (запрет на изображения в диагностике).
- Инфраструктура: production-сервер :5173 (`npm run preview`/`next start`, next-server pid 72739, лог `/tmp/next-start17.log`,
  пересобрать после правок: `npm run build`), FastAPI :8000 (uvicorn pid 69141, лог `.cache/api-e2e.log`),
  Tuwunel :8008 (pid 21846). Тёплые маршруты прогреваются curl'ом.
- **НЕ запускать pytest и e2e одновременно** на этой машине (2 ядра, 1.3 ГГц, HDD).

## Правила работы (жёсткие)

- Диагностика ТОЛЬКО текстовая: логи, DOM-снимки (error-context.md), HTML, JSON, исходники, консоль.
  Изображения/скриншоты/видео НЕ открывать (SIGILL), в т.ч. субагентами.
- Критерии успешности тестов не менять.
- Длинные прогоны — только в фоне, с ограниченными проверками.
- После каждой задачи обновлять этот файл.

## Track A (feed-actions → сервер) — ЗАКРЫТ

- Backend (источник — `argon/runtime.ts`, НЕ генерируемый `argon-runtime.mjs`):
  `interactions`: `like` (явный `body.liked` или toggle в `social_likes`), `follow` (требует явный `following`),
  `comment` (uuid `id`, идемпотентность, 409 на конфликт), `deleteComment`; social GET дополняет посты
  `likes`/`liked` и отдаёт `following`. Миграция `0012_social_likes.sql`.
- Клиент: `web/lib/social-sync.ts` (`socialApi.like/comment/deleteComment/follow`), UI лайка/комментария/подписки
  вызывает сервер с оптимистичным кэшем; подписи «(локально)» убраны.
- Гейты: pytest 12/12 (включая like toggle/follow/comment round-trip в `tests/test_argon_integration.py`),
  `npm run typecheck` 0, `npm test` зелёный.
- **Живой smoke** `web/tests/e2e/feed-actions.spec.ts` (production-сборка, отдельно): **1 passed (55.6s)** —
  лайк → `social_likes`, комментарий → `social_comments`, подписка → `social_follows`; меню показывает «Отписаться».
- **Урок:** `presidium/features/argon-runtime.mjs` генерируется `web/scripts/build-argon.mjs` из `argon/`;
  править только исходники + `npm run build:argon`, затем перезапуск воркеров FastAPI.

## Track B (шифрованные медиа на главном экране) — ЗАКРЫТ

- `web/app/page.tsx`: `attach()`/`saveVoice()` для `!`-комнат вызывают `engine.sendAttachment/sendVideo/sendVoice`
  (E2EE-гард, лимит 25 МБ, reply, toast-прогресс по `TransferProgress`); `Recorder` отдаёт `VideoMetadata`
  (duration из `performance.now()`, размеры из `getVideoTracks().getSettings()`); новый компонент `NetworkMedia`
  рендерит вложения из `NetworkMessage.attachment` (ленивая расшифровка через `downloadAttachment` + `canAutoload`);
  кнопки paperclip/video/voice включены для Matrix-комнат; из about-модалки убран «Вложения».
- `web/lib/domain.ts` (и копия в `argon/lib/domain.ts`): `Message.network={roomId,eventId,autoload?}`.
- Гейты: `npm run typecheck` 0; `npm test` 21/21; `npm run build` exit 0.
- **Живой smoke** `web/tests/e2e/message-media.spec.ts` (prod-сборка, отдельно): **1 passed (1.8м)** —
  файл из главного чата дошёл до собеседника, расшифрован (blob content совпал), на проводе `m.room.encrypted`
  без имени файла/пейлоада. Регрессия `message-edit-delete`: **1 passed (1.4м)**.
- Урок среды: `pkill -f "next start"` не убивает дочерний `next-server` (другой argv) — после рестарта preview
  проверять `ss -ltnp | grep 5173`, иначе старый билд продолжает отвечать (EADDRINUSE в новом логе).

## Track C (Phase 2 kickoff: design tokens) — DONE

- Создан `web/app/tokens.css` — канонический слой `--ds-*` (surface/text/brand/semantic/glass, типографика,
  spacing 4px, радиусы, motion, z-слои) + пере-привязка shadcn-переменных с идентичными значениями
  (визуально — no-op, но тема теперь адресуема из одного файла). `prefers-reduced-motion` зануляет motion-токены.
- `web/app/layout.tsx`: `import "./tokens.css";` сразу после `globals.css` (порядок каскада важен).
  `@theme inline` в globals.css пробрасывает `--color-*` утилиты через runtime-переменные — ре-привязка течёт автоматически.
- `docs/adr/ADR-002-design-token-layer.md` — решение зафиксировано (новый UI обязан потреблять `--ds-*`).
- Гейты: `npm run build` exit 0 (build:argon + typecheck + next build); регрессия `auth-lifecycle` 1 passed (4.2м)
  против production-сборки (pid 73721, лог /tmp/next-start18.log).
- Каркас component library — существующий shadcn-набор `web/components/ui/` (60+ компонентов) поверх новых токенов.

## Track C.1 (миграция legacy-CSS на токены) — DONE

- Во всех `web/app/*.css` точные совпадения хардкод-значений заменены на `--ds-*` токены
  (value-identical, визуально no-op): `#ff132b→var(--ds-brand)`, `#f1f1f4→--ds-text-1`,
  `#98989f→--ds-text-2`, `#1c1c1e/202024/242428/2b2b2f→--ds-surface-1..4`, `#080809→--ds-sidebar`,
  `#232326→--ds-border`, `#353539→--ds-input`, `#fff→--ds-on-brand`, `#000→--ds-surface-0`.
  Определения темы в globals.css (строки 4, 10) не тронуты по смыслу — var() разрешается независимо от порядка.
- Остались только цвета старой палитры (`#fa8051`, `#ff1239`, `#99a3b3`, `#080d13`, alpha-белые) —
  это решения визуального редизайна, не механической миграции. Один инлайн-цвет в `page.tsx`
  (звёздочка `#fa8051`) — тоже до визуального этапа.
- Гейты: `npm run build` exit 0; регрессия `message-edit-delete` 1 passed (1.4м) на prod-сборке
  (preview pid 74744, лог /tmp/next-start19.log).

## Track C.2 (каркас product-component library) — DONE

- Создан `web/components/product/`: `avatar.tsx` (`Avatar`), `media.tsx` (`useBlob`, `transferLabel`,
  `NetworkMedia`, `Media`), `recorder.tsx` (`Recorder`) — дословный перенос определений из `page.tsx`
  (поведение и классы не менялись). `page.tsx` переведён на импорты; осиротевшие импорты удалены
  (VoicePlayer, TransferProgress, useCallback, read, FileText/Download/StopCircle).
- Гейты: typecheck exit 0; `npm test` 21/21; `npm run build` exit 0; регрессия `message-edit-delete`
  1 passed (1.4м) на prod-сборке (preview pid 75863, лог /tmp/next-start20.log).
- Урок: `pkill -f "next start"` матчит и собственный bash-процесс (строка команды содержит паттерн) —
  убивать старый сервер по PID из `ss -ltnp | grep 5173`.
- Track C.3: `MessageBubble` вынесен в `web/components/product/message-bubble.tsx` (пропсы: message,
  spaceKind, matrix, actions, onStar, timeLabel); классы/локаторы сохранены (`.message-line`, `.bubble`,
  `.message-meta`, `data-message-id`). Гейты: typecheck 0, build 0, `message-edit-delete` 1 passed (1.4м),
  preview pid 76552 (/tmp/next-start21.log).
- Track C.4: `StoryCard`/`StoryViewer` → `web/components/product/story-card.tsx`, channel-post →
  `web/components/product/channel-post.tsx` (пропсы message/spaceName/actions/onStar/timeLabel);
  инлайн-цвет звёздочки #fa8051 сохранён как был (до визуального этапа). Гейты: typecheck 0, build 0,
  `message-edit-delete` 1 passed (1.4м), preview pid 77159 (/tmp/next-start22.log).

## Track C.5 (hi-fi prototype Spatial-оболочки) — DONE

- Новый маршрут `/prototype` (`web/app/prototype/page.tsx` + `prototype.css`) — статический hi-fi макет:
  сцена perspective 1400px с брендовым/инфо-свечением, 3D-сетка пола `rotateX(64deg)` с mask-fade,
  стеклянная оболочка (rail 72px | чат | side 260px) на `--ds-*` токенах, `rotateX(1.2deg)` и глубокие тени.
  Чат внутри — чёткий 2D: демо-тред, E2EE-бейдж, typing-индикатор, композер; side-панель со слоями
  (сцена/стекло/чат·2D). Все анимации под `prefers-reduced-motion:no-preference`; `@media (max-width:900px)`
  прячет side-панель. Ни одного хардкод-цвета вне `--ds-*`.
- Гейты: `npm run build` exit 0 (`/prototype` — static route); `GET /prototype` 200 с маркером «SPATIAL SHELL»;
  регрессия `message-edit-delete` 1 passed (1.4м) на prod-сборке (preview pid 77684, лог /tmp/next-start23.log).

## Track C.6 (ambient WebGL-сцена R3F) — DONE

- Новые зависимости: `three@^0.187.0`, `@react-three/fiber@^9.8.2`, `@types/three` (R3F v9 — линия React 19).
- `web/components/product/ambient-canvas.tsx` — R3F-сцена: glow-спрайты (`CanvasTexture` radial + additive blending)
  брендовый `#ff132b` и info `#5aa9e6` с медленным дрейфом, fog-faded `gridHelper` пол, dpr cap [1,1.5],
  `frameloop` off на скрытой вкладке, `powerPreference:'low-power'`.
- `web/components/product/ambient-scene.tsx` — capability gate: `prefers-reduced-motion` → CSS fallback;
  `hardwareConcurrency<4` / `deviceMemory<4` / нет WebGL → CSS fallback; иначе `requestIdleCallback` →
  `next/dynamic` ssr:false (код three.js не грузится до idle и не участвует в LCP). `pending` рендерит CSS fallback.
- `/prototype` переведён на `<AmbientScene/>`; в `prototype.css` добавлены `.ambient-layer` + `ambient-in` fade.
- Гейты: typecheck 0; `npm run build` exit 0 (`/prototype` static); новый smoke `prototype-ambient.spec.ts`
  (не в default testMatch): **2 passed (30.6s)** — canvas монтируется на «сильном» устройстве
  (hardwareConcurrency/deviceMemory=8 через addInitScript, SwiftShader рендерит), reduced-motion — fallback без canvas;
  регрессия `message-edit-delete` **1 passed (1.3м)** на prod-сборке (preview pid 78405, лог /tmp/next-start24.log).
- Замечено (отдельная дорожка, не в этой): npm audit — critical-адвизори Next.js 16.3.8 (фикс 16.4.6, вне pin),
  high vite (dev-only), zod. Нужен отдельный полностью гейтованный апгрейд.

## Track C.7 (ambient на главном экране, spatial-оболочка) — DONE

- `AmbientScene` получил проп `fallback?:ReactNode` — в прототипе DOM не изменился, на главном экране
  fallback = CSS-свечение `.app-glow` (те же orb-ы, что в hi-fi макете).
- `web/app/page.tsx`: `<AmbientScene fallback={<div className="ambient-layer"><i className="app-glow a"/><i className="app-glow b"/></div>}/>`
  — первый ребёнок `SidebarProvider` (`.app`).
- Spatial-оболочка в `globals.css` (после `.matrix-virtual-row`): `.app>.ambient-layer{z-index:-1}` — `.app`
  position:fixed создаёт stacking context, сцена рисуется за всеми панелями без поднятия их z-index
  (поднятие сломало бы mobile `.rail{position:fixed;z-index:30}` через специфичность). Панели — стекло:
  `.rail`/`.inbox`/`.inspector`/`.conversation`/`.composer-wrap` через `color-mix(in srgb, var(--ds-surface-*) X%, transparent)`
  + `backdrop-filter:blur(28px) saturate(140%)`, бордеры `--ds-glass-border`. Колонка чата (`.message-area`
  с обоями) остаётся непрозрачной — тред чёткий 2D, фича обоев цела.
- `.ambient-layer`/`ambient-in` CSS перенесены из `prototype.css` в `globals.css` (общий скоуп), дубли удалены.
- Гейты: typecheck 0; `npm test` 21/21; `npm run build` exit 0; ambient-smoke **4 passed (1.2м)**
  (`app-ambient` 2: canvas на «сильном» устройстве после регистрации, reduced-motion → `.app-glow` fallback без canvas;
  `prototype-ambient` 2 без регресса); регрессия `message-edit-delete` **1 passed (1.3м)** на prod-сборке
  (preview pid 79448, лог /tmp/next-start25.log).

## Track C.8 (стекло на остальных поверхностях) — DONE

- В spatial-секцию `globals.css` добавлены оставшиеся непрозрачные поверхности главного экрана:
  `.conversation-header` → стекло как inbox/inspector (surface-1 66% + blur 28px, glass-border);
  `.pw-page` (настройки/контакты) → `color-mix(surface-0 62%)` без backdrop-filter (большой скроллер — blur дал бы
  repaint каждый кадр на слабом железе; сцена и так мягкие свечения); `.social-top` (профиль) → blur 20px
  (фон уже полупрозрачный `#080d13d9!important` из redesign.css, трогаем только фильтр).
- Уже были прозрачными до этого: `.social-page`, `.feed-page` (`transparent!important` в redesign.css),
  `.cu-universe` (капсула), `.social-brandbar`/`.pw-header` (стекло с blur).
- Гейты: typecheck 0; `npm run build` exit 0; ambient-smoke **4 passed (1.3м)**; регрессия `message-edit-delete`
  **1 passed (1.3м)** на prod-сборке (preview pid 81152, лог /tmp/next-start26.log).

## Track C.9 (гейт по софтверному WebGL + замер бюджета) — DONE

- Perf-зонд (`tests/e2e/perf-probe.spec.ts`, диагностический, не в default testMatch) вскрыл: на этом стенде
  WebGL — софтверный (SwiftShader), R3F-сцена роняла оболочку до **1.7fps** (p50 кадра 916мс). Реальные
  устройства с GPU так не страдают, но софтверный рендер = самый слабый класс устройств — он обязан получать fallback.
- Фикс: `webglAvailable()` в `ambient-scene.tsx` читает `WEBGL_debug_renderer_info` →
  `UNMASKED_RENDERER_WEBGL`; `/swiftshader|llvmpipe|softpipe|software|basic render/i` → CSS fallback, canvas не монтируется.
- e2e ужесточены: `fakeGpu(renderer)` в `app-ambient`/`prototype-ambient` — тесты «canvas монтируется» фейкуют
  аппаратный рендерер (RTX 4090), добавлен тест «SwiftShader → fallback без canvas». Ambient-smokes **5 passed (1.6м)**.
- Замер после фикса: canvas=0 на стенде, оболочка **60.7fps, p50/p95 16.7мс** — бюджет 60fps держится даже на
  софтверном рендере. LCP зонда 3.2с — это экран входа на этом боксе (1.3ГГц/HDD), не оболочка; на реальном железе иное.
- Гейты: typecheck 0; build 0; ambient-smokes 5 passed (1.6м); регрессия `message-edit-delete` 1 passed (1.3м)
  на prod-сборке (preview pid 81923, лог /tmp/next-start27.log).

## Track C.10 (стекло на диалогах/шторках) — DONE

- Диалоги портируются в `<body>` (Radix portal) → правила в `globals.css` нескоупленные, добавлены ПОСЛЕ
  базовых `.modal`-правил (перекрывают по source order): `.modal` → `color-mix(surface-1 84%)` +
  `backdrop-filter:blur(28px) saturate(140%)` + `--ds-glass-border`; липкий футер `.modal-actions` →
  surface-1 86% + blur 18px (контент скроллится под ним); `.profile-modal` (большой скроллер) →
  surface-0 86% БЕЗ backdrop-filter (та же perf-логика, что `.pw-page` в C.8).
- Оверлей `[data-slot=dialog-overlay]`: blur 4px → **12px + saturate(120%)**, фон `#0009`. Скоупленные
  оверрайды creation.css (`.creation-backdrop` и т.п.) остаются в силе для своих диалогов.
- `.screen-editor`-шторки (info/edit-profile/edit-space/new) наследуют стеклянный фон `.modal`
  (их ранний `#09090b!important` перекрыт по source order — задумано). `.story-dialog`/`.studio-dialog`
  не тронуты — непрозрачные внутренние деки по дизайну.
- Гейты: `npm run build` exit 0; артефакт `.next/static/css/*.css` проверен текстом (все правила на месте,
  lightningcss сплитит префиксные правила — оба варианта в сборке); ambient-smokes **5 passed (1.6м)**;
  регрессия `message-edit-delete` **1 passed (1.2м)** на prod-сборке (preview pid 83162, лог /tmp/next-start28.log).

## Track C.11 (legacy-палитра → --ds-* токены) — DONE

- Убраны последние остатки старой палитры (`#fa8051`, `#ff1239`, `#99a3b3`, `#080d13` + alpha-варианты)
  с живых поверхностей. Маппинг value-identical/близкий: `#ff1239`→`var(--ds-brand)` (#ff132b),
  `#99a3b3`→`var(--ds-text-2)` (#98989f), `#080d13`→`var(--ds-sidebar)` (#080809), `#fa8051`→`var(--ds-warning)`.
- `creation.css` (9 замен, дословно — из прошлой сессии): brand alpha-тинты 9%/20%/3%/3% → `color-mix`,
  sidebar 68%/55% → `color-mix`. `redesign.css` (10 замен): brand 42%/26%/9%/8%/6%, solid → `var(--ds-brand)`;
  sidebar 85%/73%/73% → `color-mix`, solid → `var(--ds-sidebar)` (профиль, тайлы, полноэкранные посты).
  `agent.css` (5 замен): sidebar 91%/88%/85% → `color-mix`, solid ×2, brand ×2 (капсула/студия).
  `channel-post.tsx`: инлайн-звезда `#fa8051` → `var(--ds-warning)`.
- Правило порядка: alpha-литералы (`#ff1239XX`) — ДО сплошного (`#ff1239`), иначе порча префикса.
- Намеренно НЕ тронуты: мёртвый legacy-слой globals.css строк 4/6 (полностью перекрыт поздним слоем),
  розовые декоративные тинты (`#ff5370`, `#ff6981`, `#ffe1e7`, `#ff3456…`), bespoke navy-палитра agent.css,
  alpha-белые хайрлайны — это решения визуального этапа, не механической миграции.
- Гейты: `npm run build` exit 0; ambient-smokes **5 passed (1.6м)**; регрессия `message-edit-delete`
  **1 passed (1.3м)** на prod-сборке (preview pid 84189, лог /tmp/next-start29.log).

## Track C.12 (полировка сцены: pointer-параллакс + вход панелей) — DONE

- Параллакс: `AmbientScene` (`web/components/product/ambient-scene.tsx`) ставит `--scene-px`/`--scene-py`
  (нормализовано −1..1, rAF-throttled, passive `pointermove`) на `document.documentElement`; гарды:
  `prefers-reduced-motion` и `(pointer:fine)`. CSS (`globals.css`, spatial-секция): `.app>.ambient-layer`
  `translate` 14×10px, `.app-glow.a` 30×20px в ту же сторону, `.app-glow.b` −24×−16px в противоположную;
  standalone-свойство `translate` выбрано, чтобы не трогать `transform` панелей (mobile `.rail` fixed z-30).
- Входная хореография: `@keyframes shell-in` (opacity 0→1, `translate:0 10px→0 0`) на
  `.app .rail/.inbox/.conversation/.inspector`, задержки 40/80/120/160мс, `--ds-duration-slow`/`--ds-ease-out`,
  только под `prefers-reduced-motion:no-preference` (глобальный reduce-гард в globals.css:7 и так глушит).
- e2e: в `app-ambient` strong-device-тест добавлен ассерт параллакса (mouse.move → computed `translate`
  слоя ≠ `0px 0px` и является px-парой; `none` не проходит).
- Гейты: `npm run build` exit 0; ambient-smokes **5 passed (1.9м)** (параллакс-ассерт зелёный);
  регрессия `message-edit-delete` **1 passed (1.4м)** на prod-сборке (preview pid 85283, лог /tmp/next-start30.log).
- Урок среды: Bash-cwd сохраняется между вызовами — после `cd` в корень репо `npm run preview` упал
  с ENOENT (нет package.json); запускать preview явно из `presidium/web`.

## Track C.13 (глубина аватаров) — DONE

- Слой «3D avatars / depth» из Phase 2, CSS-only: `.avatar` получил многослойную глубину —
  inset-блик (`#ffffff2e`) + грунтующая тень (`0 2px 6px #00000040, 0 1px 2px #00000030`);
  на `(prefers-reduced-motion:no-preference) and (hover:hover)` — hover-наклон
  `perspective(220px) rotateX(10deg) rotateY(-10deg)` + усиленная тень, переход `--ds-duration-base`/`--ds-ease-out`.
  Существующих `transform`/`box-shadow` на `.avatar` не было — конфликтов нет.
- Гейты: `npm run build` exit 0; ambient-smokes **5 passed (1.8м)**; регрессия `message-edit-delete`
  **1 passed (1.5м)** на prod-сборке (preview pid 86177, лог /tmp/next-start31.log).

## Track C.14 (weak-GPU fallback стекла + фикс мёртвых glass-правил) — DONE

- **Диагноз упавшего e2e** (`original-frontend` «responsive screens»): не функциональная поломка
  (probe доказал, что шторка создания закрывается и оболочка восстанавливается), а бюджет времени:
  тесту нужно ~138с против лимита 120с на этой машине. Корень задержек — перерисовка backdrop-filter
  на софтверном растеризаторе (замер: закрытие шторки 4608мс с blur → 1601мс без blur → 458мс без blur+анимаций).
- **Найден реальный баг сборки**: минификатор Next 16 (Lightning CSS) при парных объявлениях
  `backdrop-filter` + `-webkit-backdrop-filter` оставлял ТОЛЬКО webkit-форму, а Chromium 153 / Firefox
  этот алиас не понимают (`CSS.supports('-webkit-backdrop-filter','none')` = false) — стекло было мертво
  в текущих Chrome/Firefox. Фикс: из исходников CSS удалены ВСЕ `-webkit-backdrop-filter`
  (agent 4, capsule 1, creation 5, globals 18, redesign 6, stories 2, prototype 1 — итого 37);
  при стандартном объявлении минификатор сам добавляет префикс, сохраняя стандартное свойство
  (`-webkit-backdrop-filter:blur(28px) saturate(140%);backdrop-filter:blur(28px) saturate(140%)` — проверено в built CSS).
- **Weak-GPU fallback** (требование мастер-плана «fallback на слабых устройствах»):
  `web/lib/gpu.ts` (`softwareGpu()` — детект SwiftShader/llvmpipe/softpipe/software/basic render через
  `WEBGL_debug_renderer_info`), `web/components/capability-marker.tsx` (ставит `html[data-weakgpu]`),
  монтаж в `app/layout.tsx`, kill-switch в `globals.css` (`backdrop-filter:none!important` под атрибутом),
  `ambient-scene.tsx` переведён на общий `softwareGpu()`.
- Проверено probe'ом: в headless (SwiftShader) атрибут ставится сам, computed blur = none;
  снятие атрибута → `blur(28px) saturate(1.4)`. То есть стекло на живых GPU и плоские панели на слабых.
- Гейты: `npm run build` exit 0 (typecheck 0); `npm test` 21/21; e2e «responsive screens» **1 passed (2.0м)**
  (критерии теста не менялись); полный дефолтный набор **5 passed (11.8м)** — соло, prod-сборка
  (preview pid 90103, лог /tmp/next-start33.log). Диагностические probe-спеки удалены.

## Следующие шаги

1. Phase 2 дальше по мастер-плану: визуальная приёмка spatial-оболочки пользователем (смотрит глазами),
   затем полировка деталей сцены и следующий слой редизайна.
