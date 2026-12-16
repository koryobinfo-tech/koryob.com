# BURGER — роҳнамо барои GitHub

Ин нусхаи тоза аз бойгонии `burger.zip` аст. `node_modules`, файли `.env`, базаҳои воқеӣ, backup-ҳо ва маълумоти фармоишгарон хориҷ карда шуданд.

## Сохтани repository
1. GitHub-ро кушоед: https://github.com/new
2. Repository name: `burger-app`; Visibility: **Private**.
3. Repository-ро бо README сохтан мумкин аст, аммо барои first push аз терминал бо repo-и комилан холӣ осонтар аст.
4. Архивро дар компютер кушоед; дар дохили `burger-app` терминал кушоед.
5. Дар Git Bash ё PowerShell иҷро кунед:

```powershell
git init
git add .
git commit -m "Initial safe BURGER source"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/burger-app.git
git push -u origin main
```

`YOUR_USERNAME`-ро бо номи GitHub-и худ иваз кунед.

## Муҳим
- Ҳеҷ гоҳ файли `.env`, базаҳои SQL, backups ё файлҳои маълумоти муштариро ба GitHub накунед.
- `npm install` барои аз нав гирифтани dependencies лозим мешавад.
- Файли `.env.example` танҳо намуна аст; арзишҳои ҳақиқиро дар `.env` нигоҳ доред.
- Панели админ бо ин тайёркунӣ иваз нашуд.
- Барномаи мобилӣ ва guest checkout ҳоло дар ин бойгонӣ сохта нашудаанд: `POST /api/orders` ҳоло `requireCustomer` дорад. Барои фармоиш бе аккаунт backend-ро баъдтар мутобиқ бояд кард.
- Агар ягон сир дар архиви аслӣ истифода шуда бошад, пеш аз production онро иваз кунед.
