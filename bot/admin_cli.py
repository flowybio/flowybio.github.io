#!/usr/bin/env python3
"""Консольная панель создателя Qcold Visit — без tkinter и X11.

Работает прямо в Termux или любом терминале. Нужен только Python 3 (stdlib).

Примеры:
    python bot/admin_cli.py                              # интерактивное меню
    python bot/admin_cli.py account create [ЛОГИН] --name ИМЯ
    python bot/admin_cli.py account list
    python bot/admin_cli.py account reset ЛОГИН
    python bot/admin_cli.py account remove ЛОГИН
    python bot/admin_cli.py admin list
    python bot/admin_cli.py admin add ID [ИМЯ]
    python bot/admin_cli.py admin remove ID
    python bot/admin_cli.py pending

Адрес воркера и ключ берутся из bot/admin_config.json рядом со скриптом
(или из --url/--key, или переменных QCOLD_BOT_URL / QCOLD_BOT_KEY).
Веб-панель для админов: https://flowybio.github.io/panel/
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

CONFIG_PATH = Path(
    os.environ.get("QCOLD_BOT_CONFIG") or (Path(__file__).resolve().parent / "admin_config.json")
)
PANEL_URL = "https://flowybio.github.io/panel/"
TIMEOUT = 20
LOGIN_RE = re.compile(r"^[a-z0-9._-]{3,32}$")


class ApiError(Exception):
    """Ошибка запроса к админ-API воркера."""


def normalize_url(value: str) -> str:
    url = (value or "").strip().rstrip("/")
    if url and not url.startswith(("http://", "https://")):
        url = "https://" + url
    return url


def load_config() -> dict:
    try:
        data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


class ApiClient:
    def __init__(self, base_url: str, admin_key: str) -> None:
        self.base_url = normalize_url(base_url)
        self.admin_key = admin_key.strip()

    def _request(self, method: str, path: str, payload=None):
        url = self.base_url + path
        data = None
        headers = {
            "X-Admin-Key": self.admin_key,
            "Accept": "application/json",
            "User-Agent": "QcoldAdminCLI/1.0",
        }
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace")
            message = raw.strip() or f"HTTP {exc.code}"
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict) and parsed.get("error"):
                    message = str(parsed["error"])
            except Exception:
                pass
            if exc.code == 401:
                message = "Неверный ключ админа (проверь admin_key в admin_config.json)"
            elif exc.code == 409:
                message = "Такой логин уже занят"
            raise ApiError(message) from exc
        except urllib.error.URLError as exc:
            raise ApiError(f"Нет связи с воркером: {exc.reason}") from exc
        except TimeoutError as exc:
            raise ApiError("Воркер не ответил вовремя") from exc
        try:
            parsed = json.loads(raw)
        except Exception as exc:
            raise ApiError(f"Воркер вернул не JSON: {raw[:200]}") from exc
        if not isinstance(parsed, dict) or not parsed.get("ok"):
            error = parsed.get("error") if isinstance(parsed, dict) else None
            raise ApiError(str(error or "Неизвестная ошибка воркера"))
        return parsed

    # --- Telegram-администраторы ---

    def list(self):
        return self._request("GET", "/admin/list")

    def add(self, user_id: str, name: str = ""):
        body = {"id": user_id}
        if name.strip():
            body["name"] = name.strip()
        return self._request("POST", "/admin/add", body)

    def remove(self, user_id: str):
        return self._request("POST", "/admin/remove", {"id": user_id})

    # --- доступы в веб-панель ---

    def accounts(self):
        return self._request("GET", "/admin/accounts")

    def create_account(self, name: str = "", login: str = ""):
        body = {}
        if name.strip():
            body["name"] = name.strip()
        if login.strip():
            body["login"] = login.strip()
        return self._request("POST", "/admin/accounts/create", body)

    def reset_account(self, login: str):
        return self._request("POST", "/admin/accounts/reset", {"login": login})

    def remove_account(self, login: str):
        return self._request("POST", "/admin/accounts/remove", {"login": login})


# ---------- вывод ----------

def fmt_time(value: str) -> str:
    text = (value or "").replace("T", " ")
    return text[:16] if text else "—"


def copy_password(password: str) -> bool:
    """Копирует пароль в буфер обмена Termux, если доступен termux-clipboard-set."""
    exe = shutil.which("termux-clipboard-set")
    if not exe:
        return False
    try:
        subprocess.run([exe], input=password.encode("utf-8"), check=True, timeout=3)
        return True
    except Exception:
        return False


def print_credentials(title: str, login: str, password: str) -> None:
    print()
    print(f"✅ {title}")
    print(f"   Логин:  {login}")
    print(f"   Пароль: {password}")
    print(f"   Вход:   {PANEL_URL}")
    print("   Пароль показывается один раз — сохрани его.")
    if copy_password(password):
        print("   Пароль скопирован в буфер обмена.")


def print_admins(data: dict) -> None:
    admins = data.get("admins", [])
    if not admins:
        print("Telegram-админов нет.")
        return
    print("Telegram-администраторы (получают уведомления о визитах):")
    for a in admins:
        print(f"  {a.get('id', ''):>14}  {(a.get('name') or '—'):<24}  добавлен: {fmt_time(a.get('addedAt', ''))}")


def print_accounts(data: dict) -> None:
    accounts = data.get("accounts", [])
    if not accounts:
        print("Доступов в веб-панель нет.")
        print("Создай: python bot/admin_cli.py account create [логин] --name Имя")
        return
    print(f"Доступы в веб-панель ({PANEL_URL}):")
    for a in accounts:
        print(
            f"  {a.get('login', ''):<22}  {(a.get('name') or '—'):<20}  "
            f"создан: {fmt_time(a.get('createdAt', ''))}  вход: {fmt_time(a.get('lastLoginAt', ''))}"
        )


def print_pending(data: dict) -> None:
    pending = data.get("pending", [])
    if not pending:
        print("В «Ожидают» никого нет.")
        return
    print("Писали боту, но пока не администраторы (можно добавить по ID):")
    for p in pending:
        print(f"  {p.get('id', ''):>14}  {(p.get('name') or '—'):<24}  писал: {fmt_time(p.get('at', ''))}")


# ---------- команды ----------

def do_account_create(client: ApiClient, login: str = "", name: str = "") -> None:
    login = login.strip().lower()
    if login and not LOGIN_RE.fullmatch(login):
        raise ApiError("Логин: 3–32 символа, латиница, цифры, точка, дефис или подчёркивание")
    name = name.strip()
    if len(name) > 64:
        raise ApiError("Имя слишком длинное (максимум 64 символа)")
    data = client.create_account(name, login)
    account = data.get("account", {})
    print_credentials("Доступ в веб-панель создан", str(account.get("login", "")), str(data.get("password", "")))


def do_account_list(client: ApiClient) -> None:
    print_accounts(client.accounts())


def do_account_reset(client: ApiClient, login: str) -> None:
    login = login.strip().lower()
    if not login:
        raise ApiError("Укажи логин")
    data = client.reset_account(login)
    account = data.get("account", {})
    print_credentials(
        f"Пароль для «{account.get('login', login)}» сброшен (старые сессии завершены)",
        str(account.get("login", login)),
        str(data.get("password", "")),
    )


def do_account_remove(client: ApiClient, login: str) -> None:
    login = login.strip().lower()
    if not login:
        raise ApiError("Укажи логин")
    data = client.remove_account(login)
    print(f"✅ Доступ «{login}» удалён.")
    print_accounts(data)


def do_admin_add(client: ApiClient, user_id: str, name: str = "") -> None:
    data = client.add(user_id.strip(), name)
    print("✅ Telegram-админ добавлен.")
    print_admins(data)


def do_admin_remove(client: ApiClient, user_id: str) -> None:
    data = client.remove(user_id.strip())
    print(f"✅ Telegram-админ {user_id.strip()} удалён.")
    print_admins(data)


# ---------- интерактивное меню ----------

MENU = """
Выбери действие:
  1  Создать доступ в веб-панель (логин + пароль)
  2  Список доступов в веб-панель
  3  Сбросить пароль веб-панели
  4  Удалить доступ в веб-панель
  5  Telegram-администраторы (список)
  6  Добавить Telegram-админа
  7  Удалить Telegram-админа
  8  Ожидающие (кто писал боту)
  9  Пароль забыт — как сбросить
  0  Выход
"""


def pause() -> None:
    try:
        input("\nEnter — в меню… ")
    except (EOFError, KeyboardInterrupt):
        raise SystemExit(0)


def ask(prompt: str) -> str:
    try:
        return input(prompt).strip()
    except (EOFError, KeyboardInterrupt):
        print()
        raise SystemExit(0)


def menu(client: ApiClient) -> None:
    print("Qcold Visit — консольная панель создателя")
    print(f"Воркер: {client.base_url}")
    print(f"Веб-панель для админов: {PANEL_URL}")
    while True:
        print(MENU)
        choice = ask("Выбор: ")
        try:
            if choice in ("0", "q", "exit", "выход"):
                return
            if choice == "1":
                login = ask("Логин (Enter — сгенерировать admin-xxxxxxxx): ")
                name = ask("Имя / подпись (необязательно): ")
                do_account_create(client, login, name)
            elif choice == "2":
                do_account_list(client)
            elif choice == "3":
                do_account_list(client)
                login = ask("Какой логин сбросить: ")
                if login:
                    do_account_reset(client, login)
            elif choice == "4":
                do_account_list(client)
                login = ask("Какой логин удалить: ")
                if login:
                    confirm = ask(f"Точно удалить доступ «{login.lower()}»? (да/нет): ").lower()
                    if confirm in ("д", "да", "y", "yes"):
                        do_account_remove(client, login)
                    else:
                        print("Отменено.")
            elif choice == "5":
                print_admins(client.list())
            elif choice == "6":
                print_pending(client.list())
                user_id = ask("Telegram ID нового админа: ")
                if user_id:
                    name = ask("Имя (необязательно): ")
                    do_admin_add(client, user_id, name)
            elif choice == "7":
                print_admins(client.list())
                user_id = ask("Какой Telegram ID удалить: ")
                if user_id:
                    confirm = ask(f"Точно убрать {user_id} из админов? (да/нет): ").lower()
                    if confirm in ("д", "да", "y", "yes"):
                        do_admin_remove(client, user_id)
                    else:
                        print("Отменено.")
            elif choice == "8":
                print_pending(client.list())
            elif choice == "9":
                print("Пароль хранится только в виде хэша — показать старый нельзя.")
                print("Сделай сброс (пункт 3) — он выдаст новый пароль.")
            else:
                print("Нет такого пункта.")
        except ApiError as exc:
            print(f"Ошибка: {exc}")
        pause()


# ---------- CLI ----------

def build_parser() -> argparse.ArgumentParser:
    epilog = (
        "Примеры:\n"
        "  python bot/admin_cli.py\n"
        "  python bot/admin_cli.py account create --name Мама\n"
        "  python bot/admin_cli.py account create mom --name Мама\n"
        "  python bot/admin_cli.py account list\n"
        "  python bot/admin_cli.py account reset mom\n"
        "  python bot/admin_cli.py account remove mom\n"
        "  python bot/admin_cli.py admin list\n"
        "  python bot/admin_cli.py admin add 123456789 @nick\n"
        "  python bot/admin_cli.py admin remove 123456789\n"
        "  python bot/admin_cli.py pending\n"
    )
    parser = argparse.ArgumentParser(
        prog="admin_cli.py",
        description="Консольная панель создателя Qcold Visit (без GUI и X11).",
        epilog=epilog,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--url", default=None, help="адрес воркера (по умолчанию из admin_config.json)")
    parser.add_argument("--key", default=None, help="ключ админа (по умолчанию из admin_config.json)")
    sub = parser.add_subparsers(dest="cmd")

    acc = sub.add_parser("account", help="доступы в веб-панель")
    acc_sub = acc.add_subparsers(dest="action", required=True)
    p = acc_sub.add_parser("create", help="создать доступ (логин и пароль)")
    p.add_argument("login", nargs="?", default="", help="логин (пусто — сгенерировать)")
    p.add_argument("--name", default="", help="имя / подпись")
    acc_sub.add_parser("list", help="список доступов")
    p = acc_sub.add_parser("reset", help="сбросить пароль")
    p.add_argument("login")
    p = acc_sub.add_parser("remove", help="удалить доступ")
    p.add_argument("login")

    adm = sub.add_parser("admin", help="Telegram-администраторы")
    adm_sub = adm.add_subparsers(dest="action", required=True)
    adm_sub.add_parser("list", help="список админов")
    p = adm_sub.add_parser("add", help="добавить админа")
    p.add_argument("id")
    p.add_argument("name", nargs="?", default="")
    p = adm_sub.add_parser("remove", help="удалить админа")
    p.add_argument("id")

    sub.add_parser("pending", help="кто писал боту, но не админ")
    sub.add_parser("panel", help="показать ссылку на веб-панель")
    return parser


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    cfg = load_config()
    url = args.url or os.environ.get("QCOLD_BOT_URL") or cfg.get("worker_url", "")
    key = args.key or os.environ.get("QCOLD_BOT_KEY") or cfg.get("admin_key", "")
    if not url or not key:
        print(
            "Не найден адрес воркера или ключ админа.\n"
            f"Ожидается файл {CONFIG_PATH} с полями worker_url и admin_key\n"
            "или параметры --url/--key (переменные QCOLD_BOT_URL/QCOLD_BOT_KEY).",
            file=sys.stderr,
        )
        return 2
    client = ApiClient(url, key)

    if args.cmd == "panel":
        print(PANEL_URL)
        return 0

    try:
        if args.cmd is None:
            menu(client)
        elif args.cmd == "account":
            if args.action == "create":
                do_account_create(client, args.login, args.name)
            elif args.action == "list":
                do_account_list(client)
            elif args.action == "reset":
                do_account_reset(client, args.login)
            elif args.action == "remove":
                do_account_remove(client, args.login)
        elif args.cmd == "admin":
            if args.action == "list":
                print_admins(client.list())
            elif args.action == "add":
                do_admin_add(client, args.id, args.name)
            elif args.action == "remove":
                do_admin_remove(client, args.id)
        elif args.cmd == "pending":
            print_pending(client.list())
    except ApiError as exc:
        print(f"Ошибка: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
