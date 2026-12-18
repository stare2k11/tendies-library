# Tendies Library

Библиотека авторских наборов .tendies для Tendies Studio. Бот принимает архив и видео в личном чате. Администратор проверяет заявку в Telegram. GitHub Actions проверяет базовую структуру принятого архива и выпускает комплект через Releases. Cloudflare Worker отдаёт каталог из D1 и файлы опубликованных работ. Сборка iOS выполняется в отдельном репозитории.

## 1. Создание репозитория с iPhone

1. В Safari открой https://github.com/new и войди в аккаунт. Если часть кнопок скрыта, включи «Запросить настольный веб-сайт» в меню страницы Safari.
2. Создай **отдельный** репозиторий `tendies-library`. Укажи Public, включи Add README, затем Create repository. Убедись, что ветка называется main. Для работы со ссылками Releases репозиторий библиотеки должен быть публичным. Репозиторий редактора можно оставить закрытым.
3. В «Файлах» распакуй Tendies-Bot.zip. В GitHub выбери Add file → Upload files. Из распакованной папки загрузи worker.mjs, library.py, test_library.py, test-worker.mjs и README.md в корень. Если загрузка README.md конфликтует с автосозданным, оставь свой README и читай эту инструкцию локально. Нажми Commit changes в main. Не загружай ZIP целиком и не создавай лишнюю вложенную папку.
4. Нужны ещё два файла в .github/workflows. Если при загрузке папки они уже появились, проверь имена. Если iPhone скрыл .github, скопируй два блока из конца этого README по одному. В GitHub нажми Add file → Create new file, в поле имени вставь полный путь вместе с точкой, вставь код без тройных кавычек, затем Commit changes. Повтори для второго файла. Вкладка Actions должна показать Deploy library и Publish wallpaper.
5. Если предлагается Enable Actions, включи их только после проверки кода. Запрещай посторонним запись в этот репозиторий. Любой, кто может менять запускаемые workflow, потенциально имеет доступ к секретам. Токены и .env никогда не загружай как файлы, не вставляй в README, Issues или чат.

## 2. Какие ключи нужны

Открой в репозитории библиотеки Settings → Secrets and variables → Actions → Secrets → New repository secret. Вводи каждое имя и значение отдельно. Начни с четырёх секретов.

- **BOT_TOKEN**. В официальном @BotFather в Telegram отправь /newbot. Задай имя и свободный username с окончанием bot. Токен вставь только в секрет. Используй нового бота, поскольку Deploy заменяет webhook. Старый сервер с getUpdates для этого бота запускать нельзя.
- **CF_ACCOUNT_ID**. Создай бесплатный аккаунт на https://dash.cloudflare.com и подтверди почту. В Workers & Pages активируй бесплатный поддомен workers.dev, если его ещё нет. Скопируй Account ID из обзора аккаунта. Домен покупать не нужно. Если в этом аккаунте уже есть Worker или D1 с именем tendies-library, остановись и выбери отдельный аккаунт либо проверь, что это твоя предыдущая установка. При повторном запуске код Worker заменяется, база используется повторно.
- **CF_API_TOKEN**. В Cloudflare My Profile → API Tokens → Create Token → Create Custom Token. Добавь разрешения **Account → Workers Scripts → Edit** и **Account → D1 → Edit**. В Account Resources выбери только свой аккаунт. Создай токен и сохрани значение сразу. Не используй Global API Key.
- **DISPATCH_TOKEN**. На GitHub открой https://github.com/settings/personal-access-tokens/new → Fine-grained token. Укажи владельца репозитория, срок действия, Repository access → Only select repositories → tendies-library. В Repository permissions выдай **Actions → Read and write**. Доступ Metadata Read-only добавится автоматически. Не выдавай Contents Write этому токену. Создай токен и сразу скопируй. Перед окончанием срока замени секрет и повторно запусти Deploy library.

## 3. Первое включение

1. В репозитории библиотеки нажми Actions → Deploy library → Run workflow → main → Run workflow. Первый запуск создаёт D1, публикует Worker и подключает Telegram. В этот момент приём заявок отключён.
2. После зелёной отметки открой запуск, в Summary скопируй адрес после LIBRARY_URL = без пробелов. Открой этот адрес с добавленным /catalog.json. Должны появиться имя бота и пустой список items. На корне адреса ответ 404 нормален.
3. Со своего личного аккаунта открой чат с ботом и отправь /start и /id. Ответ — твой числовой ID. Создай пятый секрет **ADMIN_ID** в репозитории библиотеки. Вставь число без @ и пробелов. Не используй номер телефона или ID бота.
4. Снова запусти Deploy library. При изменении любого секрета повторяй Deploy. Publish wallpaper запускается автоматически только для принятой работы или при удалении.
5. Подай тестовую работу. В чате отправь .tendies как документ с подписью ровно в три строки, например

```text
Ночной город
@myart
#ночь #город
```

Затем отдельно отправь MP4 как видео через галерею Telegram. Для совместимости с iPhone рекомендуем H.264. Максимум 19 000 000 байт на каждый файл. До восьми тегов. Нажми «Принять» под видео в личном чате администратора. Дождись ответа «Опубликовано» и появления записи в /catalog.json. Тестируй только на файлах, которые можно опубликовать для всех. Для проверки отказа отправь другую работу и нажми «Отклонить».

## 4. Подключение iOS

1. Распакуй Tendies-iOS.zip. Если в твоём репозитории уже установлена предыдущая библиотека с community.js и переменной LIBRARY_URL, переустановка исходников не нужна. Для исходной 0.5.3 Fix3 из первого архива обнови index.html, style.css и sw.js, добавь community.js. Замени .github/workflows/build-ios.yml из iOS-архива. Его текст также есть в разделе для iPhone в README этого архива. Создай резервную ветку, если вносил другие изменения в эти файлы.
2. В **репозитории iOS** открой Settings → Secrets and variables → Actions → Variables → New repository variable. Имя **LIBRARY_URL**. Значение — адрес из Summary, например https://tendies-library.example.workers.dev без /catalog.json и без кавычек. Бот и его токены в приложении не нужны.
3. Запусти Actions → Build Tendies Studio → Run workflow. Скачай артефакт при успешной сборке. Workflow сохраняет прежний способ получения неподписанного IPA, для установки требуется подпись. Открой «Библиотека обоев» и нажми ↻. Новые работы появляются при следующем обновлении каталога, открытая вкладка проверяет его раз в минуту. Для каждой новой работы собирать IPA заново не нужно.

## 5. Модерация и восстановление

- /cancel отменяет незавершённый черновик. Авторам доступна одна ожидающая заявка. /pending повторно показывает администратору до пяти первых заявок. /remove ID снимает публикацию, удаляет её релиз и тег. ID приходит боту при публикации. Уже скачанные копии останутся у пользователей.
- При отказе GitHub проверить Settings → Actions → General, доступ Actions у DISPATCH_TOKEN, имя ветки main, наличие publish.yml и срок токена. При ошибке создания релиза проверить право contents: write для publish.yml, ограничения организации и защиту тегов.
- Если Deploy library не проходит, посмотри последний этап в Actions. 401 или 403 могут означать неверное значение секрета либо недостающее разрешение. При первом запуске workers.dev может потребоваться время на активацию. Для повторной попытки запусти Deploy library снова. Не отправляй скриншоты с ключами.
- При сбое публикации заявка обычно возвращается в /pending. Если она зависла, дождись окончания задания в Actions и проверь Releases, включая черновики. Через 15 минут доступна команда /reset ID. Затем повтори принятие или удаление. Если релиз уже доступен, заверши его повторным принятием и при необходимости удали через /remove. Не оставляй публичный релиз без записи в каталоге.
- Локальная проверка без реальных секретов выполняется командами python3 -m unittest -v и node test-worker.mjs (Node 24). В тестах используются локальный SQLite и имитация ответов API.

## 6. Ограничения

Режим предназначен для небольшой модерируемой подборки ресурсов проекта. GitHub Releases публичны, включая адреса самих файлов. GitHub показывает репозиторий, теги и историю запусков. Не публикуй персональные сведения, чужие работы без разрешения и секреты. Подпись автора задаёт отправитель, её достоверность проверяет модератор. Число авторов рассчитывается по уникальным аккаунтам отправителей. Перед запуском для широкой аудитории подготовь правила, согласие на обработку данных, сроки удаления, канал жалоб и защиту от спама.

D1 хранит числовой Telegram ID, подпись, историю статусов и временные file_id. Случайные публичные идентификаторы авторов позволяют связать их работы. Файлы до приёма остаются в Telegram. Действия администратора проверяются по ID. Проверка структуры ZIP и заголовка MP4 не заменяет проверку содержимого человеком. Предпросмотр и скачивание не устанавливают обои в систему.

Не подключай платные тарифы, если нужен бесплатный запуск. На бесплатном Workers действуют лимиты запросов и процессорного времени, а на D1 — лимиты чтения, записи и объёма. Просмотр видео может вызвать несколько запросов. GitHub может ограничить файловый трафик. Для большой аудитории потребуется оценка нагрузки и подходящее хранение медиа. Отдельно следи за расходом минут macOS при сборке в закрытом iOS-репозитории.

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies
- https://docs.github.com/en/billing/concepts/product-billing/github-actions

## 7. Файлы для копирования на iPhone

### .github/workflows/deploy.yml

```yaml
name: Deploy library
on:
  workflow_dispatch:
permissions:
  contents: read
concurrency: deploy-library
jobs:
  deploy:
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    timeout-minutes: 8
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - run: node --check worker.mjs
      - run: python3 -m unittest -v
      - run: python3 library.py deploy
        env:
          BOT_TOKEN: ${{ secrets.BOT_TOKEN }}
          ADMIN_ID: ${{ secrets.ADMIN_ID }}
          CF_ACCOUNT_ID: ${{ secrets.CF_ACCOUNT_ID }}
          CF_API_TOKEN: ${{ secrets.CF_API_TOKEN }}
          DISPATCH_TOKEN: ${{ secrets.DISPATCH_TOKEN }}
```

### .github/workflows/publish.yml

```yaml
name: Publish wallpaper
on:
  workflow_dispatch:
    inputs:
      job:
        description: Moderated job ID
        required: true
        type: string
permissions:
  contents: write
concurrency:
  group: release-${{ inputs.job }}
  cancel-in-progress: false
jobs:
  publish:
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    timeout-minutes: 8
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - run: python3 library.py publish
        env:
          JOB: ${{ inputs.job }}
          BOT_TOKEN: ${{ secrets.BOT_TOKEN }}
          GH_TOKEN: ${{ github.token }}
```
