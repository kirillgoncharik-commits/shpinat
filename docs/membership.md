# Заявки на вступление в «Шпинат»

Анкета `/apply/` отправляет `form_schema=membership-v2`. Существующий Worker проверяет Turnstile и согласие, сохраняет заявку в D1, добавляет одну строку в Google Sheets и отправляет письмо через текущий почтовый маршрут. Повтор той же отправки использует её номер для поиска строки в таблице. `/contact/` принимает вопросы по прежней схеме и отправляет их на почту. Worker продолжает принимать короткие заявки без `form_schema` и черновую схему `membership-v1` от 29 ноября.

## Подключение таблицы и публикация

1. Включить Google Sheets API в Google Cloud и создать выделенный сервисный аккаунт для заявок. Достаточно доступа редактора к одной закрытой таблице «Шпинат — заявки на вступление». Заголовки листа «Заявки» задаёт `membershipHeaders` в `worker/membership.js`.
2. Применить миграцию `0003_membership_sheet.sql` к production D1. Указать в Worker ID таблицы `MEMBERSHIP_SPREADSHEET_ID` и установить секрет `GOOGLE_SHEETS_SERVICE_ACCOUNT`. Секрет хранит JSON с `client_email` и `private_key`.

   ```sh
   npx wrangler d1 migrations apply DB --remote --config worker/wrangler.toml
   npx wrangler secret put MEMBERSHIP_SPREADSHEET_ID --config worker/wrangler.toml
   npx wrangler secret put GOOGLE_SHEETS_SERVICE_ACCOUNT --config worker/wrangler.toml < /path/to/service-account.json
   ```

3. Из чистого checkout с текущими настройками Cloudflare развернуть Worker через `scripts/deploy_worker.py`. Скрипт сохраняет существующие переменные Worker и ограничивает почтовую доставку подтверждённым получателем. Проверить `/api/config` на `ready: true` и `membershipReady: true`. Затем опубликовать Pages на `shpinat.club` по команде из [growth-funnel.md](growth-funnel.md).
4. Выполнить `python3 scripts/readback.py`. Отправить тестовую анкету с синтетическими данными через сайт. Сверить номер заявки на экране, строку в таблице и письмо в действующем почтовом ящике. Повторно отправленный запрос с тем же номером должен ссылаться на ту же строку. Отдельным тестом проверить форму вопроса.

Worker использует Google Sheets с `valueInputOption=RAW`. Оставлять номер заявки в колонке A и сохранять порядок заголовков. Он связывает запись с её письмом и записью D1. При выполнении запроса на удаление или по истечении срока из политики конфиденциальности удалять заявку из таблицы, D1 и почты.

## Добавление участников

Для карточек использовать `public/residents/profiles.json`. У каждой записи есть `name`, `role`, `bio`, локальный путь `photo` в `/assets/` и, при наличии, HTTPS-ссылка `profile_url`. Профили заполняются только из сведений, которые подтверждённые участники отдельно согласовали для публикации. Пока массив пуст, раздел скрыт из навигации и sitemap; при публикации первой карточки вернуть ссылку «Участники» и разрешить индексацию страницы.
