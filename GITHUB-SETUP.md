# Загрузка VOLT City на GitHub через SSH

Проект уже подготовлен как Git-репозиторий с веткой `main` и первым commit. Приватный SSH-ключ не входит в репозиторий.

## 1. Добавьте публичный ключ

Публичный ключ находится в рабочей среде:

```text
/home/user/.ssh/volt_city_github_ed25519.pub
```

Для личного аккаунта откройте GitHub → **Settings** → **SSH and GPG keys** → **New SSH key**, выберите **Authentication Key** и вставьте всю строку из `.pub`-файла.

Если ключ нужен только для одного репозитория, вместо этого откройте репозиторий → **Settings** → **Deploy keys** → **Add deploy key**, вставьте публичный ключ и включите **Allow write access**.

Не отправляйте файл без расширения `.pub`: это приватный ключ.

## 2. Создайте пустой репозиторий

Создайте репозиторий на GitHub без автоматически созданных README, `.gitignore` и LICENSE — первый commit уже существует локально.

## 3. Подключите remote и отправьте код

Замените `OWNER/REPOSITORY` на настоящие значения:

```bash
cd /home/user/trolley-city
git remote add origin git@github.com:OWNER/REPOSITORY.git
ssh -T git@github.com
git push -u origin main
```

Если remote уже добавлен, используйте:

```bash
git remote set-url origin git@github.com:OWNER/REPOSITORY.git
```

## Следующие изменения

```bash
git add .
git commit -m "Описание изменения"
git push
```

Сборка перед отправкой:

```bash
npm test
npm run build
```
