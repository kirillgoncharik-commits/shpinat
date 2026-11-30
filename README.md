# Шпинат

Сообщество созидателей — место, где люди встречаются как люди: **https://shpinat.club/**.

Исходники: `public/` (статические страницы), `functions/api/` (Cloudflare Pages), `worker/` (закрытый обработчик заявок), `migrations/` (D1 lead log). Публичное позиционирование, формат сообщества и полная анкета вступления обновлены 30 ноября 2026. Действующие GA4, UTM, Turnstile, D1 и доставка на почту сохранены; новые анкеты также записываются в закрытую Google Sheet.

Страницы `/`, `/program/`, `/format/`, `/apply/`, `/contact/` и `/privacy/`. Заготовка `/residents/` скрыта из навигации и sitemap, пока нет подтверждённых профилей с согласием на публикацию. Неизвестные адреса возвращают 404.

```sh
npm test
npm run check
```

Зависимости для сайта не нужны. Для backend tests требуется Node 22+ с `node:sqlite`.

Production branch — `main`. Существующий Pages-проект **shpinat-pilot**, Direct Upload. Автоматическая публикация из GitHub не подключена. Публиковать через Wrangler из чистого checkout; Dashboard upload не компилирует Pages Functions.

Подробности доставки форм, аналитики, UTM, runtime configuration, privacy, дальнейших экспериментов: [docs/growth-funnel.md](docs/growth-funnel.md). Исходный запуск и подтверждённые настройки GA4/Search Console: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Переработка и текущая проверка: [docs/redesign-2026-11-05.md](docs/redesign-2026-11-05.md). Предыдущий production readback: [docs/growth-qa.md](docs/growth-qa.md).

Настройка анкеты, таблицы и каталога участников описана в [docs/membership.md](docs/membership.md).
