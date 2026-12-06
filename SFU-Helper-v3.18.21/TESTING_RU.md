# Разработка и проверка SFU Helper

## Ежедневная разработка

Открывай в Codex папку `~/Projects/SFU-Helper`. В ней хранится история Git и инструкции `AGENTS.md`. Папка `SFU-Helper-v3.18.21` внутри неё — постоянный путь к исходникам с `manifest.json`. Сохраняй этот путь при обновлениях, чтобы не менять путь установленного unpacked-расширения.

```sh
cd ~/Projects/SFU-Helper/SFU-Helper-v3.18.21
npm run dev
```

Команда открывает Chromium с отдельным профилем `~/Projects/SFU-Helper/.dev-profile`, загружает расширение и перезагружает его при сохранении файлов. Чтобы проверить изменения content scripts, обнови нужную вкладку SFU после сообщения в Terminal. Открытое всплывающее окно расширения можно закрыть и открыть снова. Заверши работу через `Ctrl+C`.

При запуске открываются CourSys, goSFU, mySchedule, Crowdmark, программа Computing Science в Academic Calendar и Course Outlines. На сайтах с авторизацией входи вручную. Если прямой вход в mySchedule не сработает, открой его из goSFU. Для запуска без этих вкладок используй `npm run dev -- --no-sites`.

Для проверки в обычном Chrome открой `chrome://extensions`, включи **Developer mode** и выбери **Load unpacked** → папку с `manifest.json`. Если расширение уже установлено из этой папки, используй **Reload** на его карточке. При загрузке из другого пути Chrome может создать отдельную установку со своими настройками. Перед заменой действующей установки экспортируй настройки и историю курсов через интерфейс SFU Helper. После изменений в обычном Chrome нажми **Reload** и обнови вкладку SFU.

## Быстрый запуск

1. Открой Terminal в папке с `manifest.json`. Используй Node.js 22 или новее.
2. Выполни `npm ci`.
3. Выполни `PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium`. Полный Chromium нужен для режима разработки и E2E.
4. Установи Poppler командой `brew install poppler`, если `pdfinfo` и `pdftoppm` ещё отсутствуют. Они нужны для браузерной проверки PDF из Crowdmark.
5. Выполни `npm run test:all` и открой `test-results/summary.json`. Успешный прогон отмечается `"status": "passed"`. Дополнительные сценарии, требующие локальных снимков страниц, могут быть пропущены.

- `npm test` проверяет логику на локальных примерах, включая сохранённые публичные страницы программ.
- `npm run test:browser` проверяет интерфейс в Chromium с тестовыми Chrome API.
- `npm run test:e2e` загружает расширение в одноразовый профиль Chromium и проверяет всплывающее окно, сохранение настройки и внедрение скрипта на синтетической странице mySchedule.

## Какие данные реальные

- `tests/fixtures/public-programs.json`: 117 официальных страниц SFU Fall 2026 — все majors и joint majors из включённого в проект каталога. Для каждой страницы записаны URL, дата получения, SHA-256 исходника и SHA-256 используемого HTML.
- `tests/fixtures/public-outlines.json`: восемь настоящих ответов SFU Course Outlines API, включая CMPT 354 Spring 2026 и CMPT 201, MBB 222, MATH 152, ECON 103, BUS 251, ENSC 220, PSYC 100 Fall 2026. Это реальные units, prerequisites, designations и опубликованные схемы оценивания.
- Пять отдельных HTML-примеров: Computing Science Spring 2026, Applied Mathematics Minor, MBB, Business, Electronics Engineering. Первые два основаны на предоставленных страницах; личные отметки истории удалены.
- Встроенный WQB-каталог: 2 971 курс. Встроенные каталоги эквивалентов, программ и CourseDiggers также проверяются.

**Истории студентов, оценки, APR-примеры и ответы RMP в тестах вымышленные.** Они намеренно комбинируются с настоящими требованиями. Реальные личные транскрипты или пользовательские аккаунты не используются. Оценки RMP и сетевые ошибки — контролируемые тестовые условия, а не утверждения о конкретном преподавателе.

## Как читать покрытие

- **Logic**: вызов настоящей функции проекта с проверкой результата, включая отрицательные сценарии.
- **DOM**: настоящий интерфейс и JavaScript в Chromium; API Chrome подменены отдельным тестовым хранилищем.
- **E2E** — установленное расширение, настоящие `chrome.runtime` и `chrome.storage`, синтетическая страница SFU.
- **Manual live**: дополнительная проверка на установленном расширении и живом сайте. Она описана ниже, но не выдаётся за автоматически выполненную.

Проверка всех 117 страниц означает покрытие форматов и инвариантов расчёта. Это не независимый полный аудит правильности каждого учебного плана. Для CS, MBB, Business, Mathematics и ряда других программ есть отдельные численные ожидаемые результаты; для всех остальных — проверки границ, статусов, повторов и выбора pathways.

## Функции и сложные кейсы

| ID | Функция | Условия проверки | Ожидаемый результат | Автоматизация |
|---|---|---|---|---|
| F01 | Сопоставление преподавателя с RMP | David Muraki против David Vocadlo; Martin Ester против Michael Ester; `Last, First`; Steve/Steven; имя в скобках; только одно имя | Совпадение фамилии и имени обязательно; явные варианты распознаются; неоднозначное совпадение отвергается | Logic: content-features |
| F02 | Overall / course ratings | Один преподаватель с хорошей общей оценкой и слабой course-оценкой; course-данных нет; 0/0 без отзывов | Источники не смешиваются; отсутствие оценки не становится нулём; fallback и отсутствие данных обозначаются | Logic: content-features + existing course-insights; Manual live |
| F03 | Score 0–100 и цвета | Rating 5, difficulty 1, N=20; rating 4, difficulty 3; отсутствующие данные; границы цветов | Результаты 100, 75 и unknown соответственно; нет выдуманной оценки | Logic: content-features |
| F04 | Предупреждение о слабом преподавании конкретного курса | Хороший overall; заметно худший course; один отзыв против восьми; fallback overall вместо course | Warning только при достаточных course-данных и заметном снижении | Logic: content-features |
| F05 | Best / worst highlights | 0, 1, 2, 5, 6, 10 и 15 преподавателей; один и тот же кандидат в разных позициях | Best и worst не пересекаются; максимум пять с каждой стороны; нет двойной подсветки | Logic: content-features |
| F06 | Сортировка CourSys | Asc/desc; одинаковые оценки; null; различное количество offerings; 20 видимых строк из 100 найденных | Unknown всегда в конце; порядок одинаковых оценок стабилен; средневзвешенная оценка рассчитана по offerings | Logic: content-features, table-and-catalog |
| F07 | DataTables и фоновая загрузка | Вложенные search/order; несколько subjects; другая страница той же выборки; новый фильтр; 12 001 строка | Параметры не теряются; paging не меняет ключ выборки; новый фильтр меняет; лимит 12 000 явно отмечен как truncated | Logic: table-and-catalog; Manual live |
| F08 | Поиск subjects и shortcuts | У MBB больше завершённых курсов; повтор CMPT; F/IP/Planned; четыре pins; неизвестный subject | Считаются уникальные завершённые курсы и transfer; все явные pins сохраняются; All subjects доступен | Logic + DOM: content-features, browser/features |
| F09 | Pin / unpin и клавиатура | Закрепить MATH при пустом фильтре; затем найти MBB через ArrowDown/Enter; отключить helper | Pin не меняет фильтр; Enter меняет native select; настройки сохраняются; при отключении возвращается native select | DOM: browser/features |
| F10 | CourseDiggers | Известный ID; неизвестный курс; страница входа/503; отсутствующая метрика; Fail Rate 110% рядом с Average Grade 75% | Точные ID используются только при наличии; неизвестное не ведёт на чужой курс; некорректный процент не заимствует соседнее значение | Logic: table-and-catalog; Manual live |
| F11 | Карточка курса / боковая панель | Широкий экран с правым/левым свободным местом; нет gutter; 390 px; слишком низкое окно; Escape; resize | Карточка помещается, не сжимает страницу повторно; узкий экран использует popup; закрытие возвращает layout | Logic: course-panel-layout; Manual live для drag/scroll/native page |
| F12 | История и Last / Next Offered | Будущая секция; Winter/Spring alias; три biennial года; редкая или устаревшая история | Future не попадает в Last Offered; Scheduled важнее оценки; sparse/stale история не даёт ложного прогноза | Logic: offering-pattern, course-insights |
| F13 | Предсказание преподавателя | Много Fall против меньше Spring; Burnaby/Surrey; Stan Sessional; будущие записи; co-teaching | Сезон и кампус учитываются; незанятые позиции исключены; future не доказывает прошлый опыт | Logic: course-insights |
| F14 | Исторический outline | Assigned instructor; другой instructor/курс/term/section; current outline появился во время загрузки; notes-only | Exact identity и term обязательны; current имеет приоритет; notes-only не считается опубликованным outline | Logic: outline-history, public-outlines |
| F15 | Grading statistics | Реальный CMPT354 40/20/40; MATH152 18/14/14/14/40; ECON103 10/10/35/45; shared weights; incomplete/bonus/range | Сумма корректна; midterms объединяются в 42; неподходящие схемы не усредняются; не теряются реальные labels | Logic: outline-history, public-outlines |
| F16 | Безопасный rich text | Script, iframe, onclick, javascript URL вместе с обычным жирным текстом и ссылкой | Активная разметка удаляется; безопасное оформление сохраняется | Logic: public-outlines |
| F17 | Prerequisites | Реальный MATH152: MATH151 C- либо MATH154/157 B; OR/AND; corequisite; minimum units; credit exclusion; неизвестное approval | Достаточный путь даёт met; слабая оценка не проходит; непройденные альтернативы выполненной OR-группы нейтральны; unknown не становится met | Logic: prerequisites; DOM: browser/features |
| F18 | Native prerequisite marker | Refresh дважды; отключить helper; открыть/закрыть native description; изменить историю | Один marker; marker не попадает в собственный текст требований; отключение удаляет marker и подсветку | DOM: browser/features; Manual live для native async expand |
| F19 | Прогресс units для программы | Все 117 majors/joint majors; пусто/F/ungraded/IP/Planned; полный набор; повторный импорт; разные streams/credentials | Незавершённые дают 0 green; повтор не удваивает; completed ≤ target; процент 0–100; обе половины альтернатив не суммируются | Logic: public-program-matrix, program-units |
| F20 | Stream / credential / concentration | Mathematics scientific/biomathematics; CS BSc/BA/BEd; MBB Infection/Cells; Business concentration | Взаимоисключающие программы не складываются; выбранный вариант сохраняется; optional concentration не прибавляется к полному major | Logic + DOM: program-units, program-pathways, public-program-matrix, browser/features |
| F21 | Course equivalence / substitution | CMPT130/135 вместо допустимых вариантов; одобренная комбинация из нескольких курсов; только часть комбинации; F/IP; прямой вариант и equivalent вместе | Нужны все части комбинации; успешный прямой вариант имеет приоритет; одна попытка не закрывает несколько дополнительных slots | Logic: course-equivalents, program-progress, program-pathways |
| F22 | WQB | C- против D; 6 units одним курсом; transfer W; upper W вне major; dual B-Hum/B-Soc; ретейки; joint/second degree; stale designation | Выполняются и units, и course count; верхний W только SFU/major; одна physical course не занимает две breadth-категории | Logic: wqb |
| F23 | Реальные WQB metadata | Восемь фактических sections API; quantitative MATH/BUS/ENSC/ECON; PSYC B-Soc; N/A | Designation и units совпадают с ответом именно этой section; N/A не превращается в Q/W | Logic: public-outlines |
| F24 | goSFU Course History import | Новый курс; обновление только WQB; повторный импорт; Planned в неправильном term; две завершённые попытки | Метаданные обновляются; повторный импорт идемпотентен; placeholder переносится; реальные ретейки не сливаются | Logic: settings-import; Manual live |
| F25 | Academic Requirements import / sync | Expanded/частично collapsed; satisfied с IP; старый snapshot без оценки; другой major; sign-in HTML | IP не становится completed; сохранённая оценка не стирается; чужие требования не наследуются; пустой report даёт понятную ошибку | Logic: academic-import, wqb |
| F26 | Planner: курсы, статусы, оценки | F, FD, NC, WD, WE, W, AU, N, IP, пустая оценка; Transfer; A+/C-/D/P/CR; неверное A+++ | Earned units только за подтверждённое завершение; transfer учитывается один раз; неверная оценка очищается; A- сохраняется и обновляет итог | Logic + DOM: planner-regression, browser/features |
| F27 | GPA и ретейки | Раньше A, позже C; одинаковые B в двух terms; будущий Planned; IP со старой A; transfer; 4-unit A и 3-unit F | Для повторов берётся более высокая SFU-оценка; при равенстве — поздняя; unfinished и transfer исключены; взвешенный GPA = 2.286 | Logic + DOM: planner-regression, browser/features |
| F28 | Семестры и standing | 29.99/30, 59.99/60, 89.99/90; Fall→Spring→Summer; удалить текущий или последний future term | Year меняется на правильной границе; диапазон без пропуска; удаление разрешено только для последнего добавленного будущего term | Logic: planner-regression; Manual live для кнопок семестров |
| F29 | Settings import/export | Settings JSON с pins; course export вместо settings; отмена; сломанный JSON; 13 MB; theme до импорта | Схемы различаются; отказ безопасен; файл валидируется; импорт курсов сохраняет остальные предпочтения | Logic + DOM: settings-import, browser/features |
| F30 | Полный экспорт курсов | Transfer WQB, section, title, APR, stream preferences, report attempt без обычного course row | Сохраняются все попытки и provenance; unmapped APR attempts не теряются; недоступные catalog details не выдумываются | Logic: settings-import |
| F31 | Clear cache / reset | Кэш RMP рядом с APR/WQB/preferences/grades; данные другого приложения; Reset preferences | Cache удаляется; пользовательские академические данные остаются; Reset сохраняет planner и удаляет pins по явному действию | Logic + DOM: settings-import, browser/features |
| F32 | Theme, master/site controls, navigation | Dark/light/auto; narrow viewport; helper off; отдельный site off; переходы/Back | Theme применяется; программа и subject search очищаются при off; native элементы восстанавливаются; переход не теряет изменения | DOM частично; Manual live для всех сайтов и Back/Forward |
| F33 | Сеть, кэш и таймауты | Одновременные GET/GraphQL; bypass; 503→retry; timeout; неподдерживаемый host/method | Запросы дедуплицируются; ошибки не кэшируются навсегда; timeout возвращается как recoverable; чужой host отвергается | Logic: background-regression |
| F34 | Debug log / export | Nested token/cookie/authorization; query token; нормальный course code; слишком длинные данные | Секреты скрыты; полезный контекст сохранён; лог не ломает основной сценарий | Logic: background-regression; Manual live для кнопки Debug log |
| F35 | Popup, goSFU Cart, mySchedule и Outlines integration | Каждый site toggle отдельно; master off; страница без преподавателя; добавление async rows | Добавления работают только на включённом сайте; имя и расписание не теряются; нет дубликатов после async update | Manual live; общая логика имен/статусов/сети покрыта отдельно |

## Быстрые сценарии для ручной проверки на установленных расширении и Chrome

Автотесты не входят в ваш goSFU и не проверяют доступность RMP или CourseDiggers прямо сейчас. Следующие действия выполняйте на тестовой копии настроек; перед импортом сохраните свой export.

1. **Computing Science:** открой страницу major Spring/Fall 2026; сравни BSc, BA и BEd; проверь одну концентрацию и upper W CMPT376W. Ожидай раздельные pathways и сохранение выбранного credential.
2. **Applied Mathematics Minor:** выбери Scientific Computing, затем Biomathematics; проверь MATH151 вместо Calculus I alternatives. Ожидай одну использованную alternative, а не сумму всех вариантов.
3. **MBB:** выбери Cells and Disease, затем Infection and Immunity. Ожидай отсутствие двойного подсчёта разных streams. Проверь MBB222 IP→A после обновления истории.
4. **Business:** сравни Accounting/Finance/Marketing в статусах концентраций. Общий 120-unit target не должен становиться суммой всех concentration tables.
5. **Electronics Engineering:** проверь engineering core и linked ESD electives. Если список требует отдельного разрешения/страницы, ожидай review, а не автоматическое graduation clearance.
6. **Другие majors:** Economics, Psychology, English, Operations Research, Resource and Environmental Management; проверь 120-unit общий минимум там, где он явно опубликован, плюс отдельные курсовые условия.
7. **CourSys:** выставь фильтр с несколькими курсами и ≥2 страницами; отсортируй по overall, потом course, потом native heading; измени subject. Ожидай стабильные ties, unknown в конце и восстановление native sorting.
8. **RMP:** проверь преподавателя с полным именем, неоднозначной фамилией и отсутствующей course-оценкой. Ожидай честный fallback/missing, а не rating другого человека.
9. **goSFU:** импортируй историю дважды; отдельно обнови WQB у transfer. Ожидай ноль дублей и сохранённые grades. Раскрой APR Breadth и проверь, что IP не закрывает требование.
10. **mySchedule и Course Cart:** выключи только соответствующий site toggle, затем master. Ожидай native имена и курсы без helper badges; включи снова и дождись async rows — дубликатов быть не должно.
11. **Cards:** открой R, прокрути страницу и карточку отдельно; нажми Escape; повтори при 390 px и после resize. Ожидай восстановление размеров страницы.
12. **Backup:** экспортируй Settings и Courses, импортируй в отдельной тестовой копии расширения; очисти cache. Сверь grades, WQB, APR, streams и pins. Не импортируй тестовые профили поверх единственной копии личной истории.

## Исправления, закреплённые новыми регрессиями

1. Earned credits больше не включают F, withdrawal, IP и неподтверждённую пустую оценку.
2. GPA использует лучшую завершённую SFU-попытку, позднюю при одинаковой оценке; Planned/IP не стирают предыдущую завершённую попытку. Основание: [SFU Repeated Courses](https://www.sfu.ca/students/calendar/2026/fall/fees-and-regulations/enrolment/policies-and-procedures.html).
3. Clear cache сохраняет APR, WQB, pathway preferences и пользовательские course details.
4. Null/пустой score не превращается в нулевую оценку при сортировке и усреднении.
5. Явный вариант first name в скобках участвует в проверке личности преподавателя.
6. Неиспользованные альтернативы выполненной prerequisite OR-группы остаются нейтральными.
7. Некорректный процент CourseDiggers не заимствует число из соседней метрики.

## Где результаты

`test-results/summary.json` содержит версию, время запуска и итоги. Подробные отчёты JUnit записываются в `unit.xml`, `browser.xml` и `e2e.xml`. Ручные проверки на живых сайтах выполняются отдельно.
