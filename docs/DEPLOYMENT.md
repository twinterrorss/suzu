# Accounting app: запуск на собственном сервере

Подготовлено 31 октября 2026 года. Комплект рассчитан на Linux VPS: браузерное приложение, Caddy с HTTPS и отдельный стек Supabase на том же сервере. Старый тестовый сайт и его база не используются. Покупка сервера, домена, почты и фактическое развёртывание ещё не выполнены.

## Что подготовлено

- `Dockerfile` собирает приложение и отдаёт его через Caddy. Секретный `.env` не попадает в сборку.
- `deploy/compose.yaml` перезапускает контейнер после сбоя/перезагрузки, сохраняет сертификаты, ограничивает журналы.
- `deploy/Caddyfile` обслуживает приложение, маршруты React и API. Studio не публикуется. Проверка самого веб-сервера: `/healthz`.
- `deploy/supabase-local.override.yaml` оставляет API и PostgreSQL доступными только с самого VPS. Он предназначен именно для официального релиза `self-hosted/v0.8.3`.
- `scripts/deploy-migrate.mjs` применяет миграции одной транзакцией, записывает контрольные суммы и отказывается повторно применять изменённый файл.
- `.github/workflows/verify.yml` выполняет проверки при изменении репозитория и в запросах на объединение. В текущей папке Git не настроен: workflow начнёт работать после помещения проекта в GitHub.

## Доступы и решения владельца

Нужны Linux VPS с SSH, два DNS-имени (`accounting.example.kz` и `api.accounting.example.kz` здесь только примеры), SMTP для писем и отдельное хранилище резервных копий. Место размещения рабочей базы и копий подтверждается у поставщиков. На компьютере разработчика хранить рабочую базу не требуется.

На сервере понадобятся Docker Engine, Docker Compose 2.24.4 или новее, Git, Node.js 22.12+, клиент PostgreSQL той же основной версии, что и база, restic, OpenSSL и jq. Для Docker и Node используйте инструкции их поставщиков. Самостоятельная установка ПО или оплата в этой работе не выполнялись.

## Supabase для новой базы

Исходный стек берётся из [официального релиза Supabase](https://github.com/supabase/supabase/tree/self-hosted/v0.8.3/docker), по [официальной инструкции установки](https://supabase.com/docs/guides/self-hosting/docker). Не заменяйте релиз на `master` без проверки изменений.

На подготовленном VPS:

```sh
git clone --depth 1 --branch self-hosted/v0.8.3 https://github.com/supabase/supabase /srv/supabase
cd /srv/supabase/docker
cp .env.example .env
printf 'ref=self-hosted/v0.8.3\n' > .supabase-version
sh utils/generate-keys.sh
sh utils/add-new-auth-keys.sh
chmod 600 .env
```

Результат генерации содержит секреты: не публикуйте его и не прикладывайте к отчёту. Проверьте замену всех демонстрационных паролей и ключей. Настройки адресов и почты внесите в `/srv/supabase/docker/.env`:

```dotenv
SUPABASE_PUBLIC_URL=https://api.accounting.example.kz
API_EXTERNAL_URL=https://api.accounting.example.kz/auth/v1
SITE_URL=https://accounting.example.kz
ADDITIONAL_REDIRECT_URLS=https://accounting.example.kz/verify-email,https://accounting.example.kz/reset-password,https://accounting.example.kz/dashboard
ENABLE_EMAIL_SIGNUP=true
ENABLE_EMAIL_AUTOCONFIRM=false
```

Параметры `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL`, `SMTP_SENDER_NAME` заполните по данным почтового поставщика. Для ввода кода подтверждения письмо должно включать `{{ .Token }}`; стандартное письмо может содержать только ссылку. Настройте шаблон через поддерживаемые параметры Auth выбранного релиза и проверьте доставку, код и ссылку на тестовом адресе. Не используйте адреса старого сайта.

Для каждого запуска Supabase обязательно применяйте ограничение портов:

```sh
docker compose -f docker-compose.yml -f /srv/accounting-app/deploy/supabase-local.override.yaml pull
docker compose -f docker-compose.yml -f /srv/accounting-app/deploy/supabase-local.override.yaml up -d
docker compose -f docker-compose.yml -f /srv/accounting-app/deploy/supabase-local.override.yaml ps
```

Не запускайте позднее только `docker compose up`: без override порты могут снова стать публичными. Для постоянной настройки внесите оба файла в `COMPOSE_FILE` исходного `.env`. Ограничьте SSH доверенными адресами, откройте снаружи только необходимые порты 80/443 и SSH. Проверяйте доступность извне: правила Docker требуют отдельной проверки и не всегда совпадают с ожиданиями от обычного firewall.

Studio при необходимости доступна через SSH-туннель к `127.0.0.1:8000`; публичный прокси её закрывает. Доступ администратора должен иметь отдельные сильные пароли. Приватные серверные ключи никогда не записывайте в `VITE_*`.

## Миграции приложения

Скопируйте `deploy/ops.example.json` в `/etc/accounting-app/ops.json`, исправьте пути. Создайте `/etc/accounting-app/source.pgpass` с правами `600`:

```text
127.0.0.1:54322:postgres:supabase_admin:ПАРОЛЬ_БАЗЫ
```

Спецсимволы `:` и `\` в пароле экранируются по правилам `.pgpass`. Пароль не передаётся в командной строке.

```sh
cd /srv/accounting-app
node scripts/deploy-migrate.mjs /etc/accounting-app/ops.json
```

Скрипт предназначен для новой базы и дальнейших обновлений, сделанных этим же скриптом. Базу с уже существующими таблицами приложения и неизвестной историей он не принимает. Историю такой базы нужно сначала сверить вручную. Откат при ошибке относится к транзакции миграций; успешные изменения схемы нельзя отменять возвратом старого контейнера.

## Приложение и домен

Расположите исходники в `/srv/accounting-app`. Создайте `deploy/.env` из `deploy/.env.example`, укажите домены и только публичный ключ Supabase. Каждому выпуску присваивайте новый `APP_IMAGE`, например `accounting-app:2026-10-31-1`. Не пересобирайте старый тег, который может понадобиться для отката.

Базовые Node/Caddy образы в примере заданы обновляемыми тегами. Перед утверждением выпуска зафиксируйте проверенные SHA256 digest в `NODE_IMAGE` и `CADDY_IMAGE` и сохраните их в журнале выпуска. Сборка не проверяет безопасность образов автоматически.

```sh
cd /srv/accounting-app
docker compose --env-file deploy/.env -f deploy/compose.yaml build
docker compose --env-file deploy/.env -f deploy/compose.yaml up -d --no-build
docker compose --env-file deploy/.env -f deploy/compose.yaml ps
```

DNS обоих имён должен указывать на VPS, а порты 80/443 — быть доступны для получения сертификата. Caddy получает и обновляет сертификаты автоматически. Данные Caddy сохраняются в Docker volumes. Здесь используется host networking: эта конфигурация предназначена для Linux VPS, а не запуска через обычную сеть Docker Desktop.

Сначала проверьте регистрацию, письмо, вход, операции и экспорт в отдельной тестовой среде. Клиентский адрес API вшивается при сборке: при изменении API-имени или публичного ключа приложение надо пересобрать. Google Analytics по умолчанию не включена; текущая политика CSP допускает только собственные скрипты и API проекта.

## Проверки, обновление, откат

Локальные команды:

```sh
pnpm install --frozen-lockfile
pnpm run verify
node tests/browser-all.cjs
```

Браузерные проверки используют изолированные тестовые ответы. Они не подтверждают доставку SMTP и работу настоящего банковского API. Установленный браузер выбирается через `BROWSER_PATH`; CI устанавливает Chromium.

Перед обновлением нужна успешная резервная копия и сохранённый тег предыдущего приложения. Проверьте новую версию на тестовой базе, примените новые миграции, соберите новый тег и выполните `up -d --no-build`. При ошибке интерфейса верните `APP_IMAGE` к сохранённому тегу и выполните ту же команду без сборки. Такое возвращение допустимо только при совместимости старого кода с новой схемой. Восстановление базы выполняется отдельной процедурой, без автоматического затирания работающей базы.

Для доступности создайте защищённый JSON-файл:

```json
{"appUrl":"https://accounting.example.kz","apiUrl":"https://api.accounting.example.kz","publicKey":"ПУБЛИЧНЫЙ_КЛЮЧ"}
```

```sh
node scripts/ops.mjs health /etc/accounting-app/health.json
node scripts/ops.mjs backup-freshness /etc/accounting-app/ops.json
```

Эти команды возвращают ненулевой код при сбое или копии старше 30 часов. Подключите их к внешнему мониторингу и назначьте человека, получающего уведомления. Сам журнал сервера не заменяет доставку уведомления. Код не отправляет сообщения владельцу автоматически.

До публичного запуска остаются реальные проверки SMTP, HTTPS, восстановления полного стека, двух аккаунтов, нагрузка на выбранном VPS, одобрение бухгалтера и независимый аудит безопасности. Подключение банка выполняется отдельно по его документации и доступам.
