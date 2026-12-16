# BURGER — муҳоҷирати бехатари SQLite → Neon PostgreSQL

**ҲОЛО ҲЕҶ ЧИЗРО ДАР RENDER НАВ НАКУНЕД.** Базаи ҳозираи Render Free SQLite дар файли муваққатӣ аст. Render Free Shell/SSH надорад. Нусхаи базаи хом (барои ҳамаи ҷадвалҳо 100%-ӣ) танҳо бо дастрасӣ ба файли худи SQLite имконпазир аст. Воситаи браузер поён маълумоти *дастрас тавассути API*-ро нусха мегирад. Агар SQLite аллакай баъди хоб рафтани Render пок шуда бошад, маълумоти пештара танҳо аз backup-и пешина барқарор мешавад.

## 1. Суроғаи база

Neon Free, project `BURGER` = `young-wave-92244747`, database `burger`. Нест/дигар намекунем базаҳои `DONAT-TJ` ё `KORYOB`.

## 2. ФАЙЛИ ЗАХИРАВӢ — пеш аз ҳама

1. Дар Windows Chrome саҳифаи **https://burger-app-919c.onrender.com/admin.html**-ро кушо ва ҳамчун админ ворид шав.
2. **F12** → **Console**-ро интихоб кун.
3. Аз GitHub файли [`migration/export-from-render-admin-console.js`](migration/export-from-render-admin-console.js)-ро кушо ва **Raw → Ctrl+A → Ctrl+C**.
4. Ба Console-и ҳамон саҳифаи админ баргард; кодро гузор (**Ctrl+V**) ва **Enter**.
5. Скрипт фақат аз ҳамон Render API маълумот мехонад ва файли `BURGER-BACKUP-YYYY-MM-DD.json`-ро дар компютерат сабт мекунад. **Файлро ба GitHub, чат, Google Drive ё одамони дигар нафирист** — дар дохилаш номи муштариён, телефонҳо, фармоишҳо ва хешҳои парол ҳаст.
6. Дар Console шумораҳоро санҷ: маҳсулот, муштариён, фармоишҳо ва реклама. Агар Console нишон диҳад, ки ин маълумот нест ё нусхабардорӣ ноком шуд, **ба қадами навбатӣ нагузар**.
7. Агар реклама бошад, скрипт акс/видеои воқеиро ҳам мегирад. Агар файл ҳоло дар Render нест бошад, скрипт хато медиҳад — зеро нусхаи пурра нест.
8. Агар `paymentsTotal > 0`, нусхаи API барои ҳамаи майдонҳои пардохтҳо пурра нест. Скрипти импорт **импортро қатъ мекунад**: барои чунин ҳолат нусхаи хоми SQLite ё тарҳи махсуси муҳоҷират зарур аст.

**Муҳим:** Ҳисоби админ бояд пас аз гузариш ба Neon аз нав таъсис дода шавад, чун хеши пароли админ тавассути API-и ҳозира экспорт намешавад. Пароли админро ба ман нафирист.

## 3. Санҷиши backup дар Windows

Дар PowerShell-и Windows:

```powershell
cd E:\burger-app
git fetch origin
git switch feat/burger-android-customer-login
npm ci
node migration/import-to-neon.cjs "C:\Users\Layoqat\Downloads\BURGER-BACKUP-2026-11-04.json" --dry-run
```

**Номи файлро аз Downloads-и худат гузор.** Натиҷаи лозима: `DRY RUN PASSED`.

## 4. Кӯчонидани маълумот ба Neon (фақат баъди нусхаи бехатар)

Дар Neon `BURGER` → **Connection Details** → Connection string (PostgreSQL) → Copy.

Дар ҳамон PowerShell, бе нишон додани парол ба чат:

```powershell
$env:DATABASE_URL = Read-Host "Paste the private Neon PostgreSQL URL"
node migration/import-to-neon.cjs "C:\Users\Layoqat\Downloads\BURGER-BACKUP-2026-11-04.json" --import
Remove-Item Env:DATABASE_URL
```

Импорт тамоми воридкуниро дар як транзаксия мекунад ва пеш аз навиштан санҷиш мекунад, ки база холӣ аст. Агар номувофиқатӣ бошад, **ROLLBACK** мешавад. Агар ҳамааш дуруст бошад `IMPORT COMPLETE` мебарояд.

## 5. Иваз кардани Render аз SQLite ба Neon

**Танҳо баъди `IMPORT COMPLETE`, ва вақте дар SQLite дигар фармоишҳои нав сабт намешаванд.**

1. GitHub PR #8 бояд ба `main` ворид гардад. Агар Render auto-deploy фаъол бошад, пеш аз merge онро муваққатан ғайрифаъол кун, то бетаваққуф нав нашуд.
2. Render → **BURGER** → **Environment**:
   - `DATABASE_URL` — Neon connection string (махфӣ);
   - `PG_SSL=true`;
   - `NODE_ENV=production`;
   - `ALLOWED_ORIGIN=https://burger-app-919c.onrender.com`.
3. `Save and deploy` танҳо баъди тайёр будани backup ва import.
4. `/health` бояд `{"status":"ok","database":"postgresql"}` баргардонад.
5. Дар `/admin.html` ҳисоби админро аз нав насб кун; худи панел ҳамон веб мемонад.
6. Маҳсулотҳо, муштариён ва ҳама фармоишҳои ҳозираро бо шумораи backup муқоиса кун; баъд APK-и навро насб кун.

## 6. Чӣ ҳанӯз кафолати 100% нест

- Рекордҳои дафтари молиявӣ (payments, payment_attempts, payment_events, refunds) дар API пурра дастрас нестанд; агар чунин маълумот бошад, импорт боздошта мешавад.
- Рекордҳои кӯҳнаи `guest_order_attempts` (идемпотентии фармоиш) ва сессияҳо тавассути API кӯчонида намешаванд. Дар лаҳзаи муҳоҷират фармоишҳои номуайян бояд ҳал карда шаванд.
- Акс/видеои қаблан гумшудаи Render Free аз нав барқарор намешавад, агар нусхаи пештара нест.
- Барои кори воқеии 24/7 Render Free баъди бекорӣ хоб меравад; PostgreSQL мушкили гумшавии **маълумоти база**-ро ҳал мекунад, на кори беисти сервер.
- Барои муҳити воқеӣ автоматизатсияи backup, мониторинг, тестҳои Android ва ҳифзи маълумоти муштариён лозиманд.
