#!/usr/bin/env python3
"""GUI создателя для управления Telegram-ботом и веб-панелью Qcold Visit.

Два раздела:
  • Telegram-админы — кому приходят уведомления о визитах, и «Ожидают»;
  • Веб-панель — логины/пароли для входа админов в журнал визитов
    (https://flowybio.github.io/panel/).

Запуск:
    python admin_gui.py

Нужен только Python 3 со стандартной библиотекой (tkinter + urllib).
Настройки подключения хранятся рядом в admin_config.json:
    {"worker_url": "https://...workers.dev", "admin_key": "..."}
"""

from __future__ import annotations

import json
import os
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path

try:
    import tkinter as tk
    from tkinter import messagebox, ttk
except Exception as exc:  # pragma: no cover - зависит от окружения
    raise SystemExit(
        "Не удалось загрузить tkinter. Установите Python с поддержкой Tk "
        f"(на Termux: pkg install python python-tkinter; для окна нужно X11/Termux:X11).\n{exc}"
    )

CONFIG_PATH = Path(
    os.environ.get("QCOLD_BOT_CONFIG") or (Path(__file__).resolve().parent / "admin_config.json")
)
PANEL_URL = "https://flowybio.github.io/panel/"
TIMEOUT = 20
LOGIN_RE = re.compile(r"^[a-z0-9._-]{3,32}$")


class ApiError(Exception):
    """Ошибка запроса к админ-API воркера."""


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
            "User-Agent": "QcoldAdminGUI/1.0",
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
                message = "Неверный ключ админа (проверьте admin_key в настройках)"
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

    # --- Доступы в веб-панель ---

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


def save_config(worker_url: str, admin_key: str) -> None:
    data = {"worker_url": normalize_url(worker_url), "admin_key": admin_key.strip()}
    try:
        CONFIG_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        try:
            os.chmod(CONFIG_PATH, 0o600)
        except OSError:
            pass
    except OSError:
        pass


def fmt_time(value: str) -> str:
    text = (value or "").replace("T", " ")
    return text[:16] if text else "—"


class CredentialsDialog(tk.Toplevel):
    """Показывает логин и пароль веб-панели с кнопками копирования."""

    def __init__(self, parent, title: str, login: str, password: str) -> None:
        super().__init__(parent)
        self.title(title)
        self.resizable(False, False)
        self.configure(padx=16, pady=14)
        self.transient(parent)
        self._login = login
        self._password = password

        ttk.Label(self, text=title, font=("TkDefaultFont", 11, "bold")).grid(
            row=0, column=0, columnspan=3, sticky="w"
        )
        ttk.Label(self, text=f"Вход в веб-панель: {PANEL_URL}", foreground="#666666").grid(
            row=1, column=0, columnspan=3, sticky="w", pady=(2, 10)
        )

        ttk.Label(self, text="Логин:").grid(row=2, column=0, sticky="w", pady=3)
        login_entry = ttk.Entry(self, width=32)
        login_entry.insert(0, login)
        login_entry.configure(state="readonly")
        login_entry.grid(row=2, column=1, sticky="ew", pady=3)
        ttk.Button(self, text="Копировать", command=lambda: self._copy(login, "Логин скопирован")).grid(
            row=2, column=2, padx=(8, 0)
        )

        ttk.Label(self, text="Пароль:").grid(row=3, column=0, sticky="w", pady=3)
        pass_entry = ttk.Entry(self, width=32, font=("TkFixedFont", 10))
        pass_entry.insert(0, password)
        pass_entry.configure(state="readonly")
        pass_entry.grid(row=3, column=1, sticky="ew", pady=3)
        ttk.Button(self, text="Копировать", command=lambda: self._copy(password, "Пароль скопирован")).grid(
            row=3, column=2, padx=(8, 0)
        )

        ttk.Label(
            self,
            text="Пароль показывается один раз — сохраните его или передайте админу.\n"
                 "Сбросить пароль можно здесь же кнопкой «Сбросить пароль».",
            foreground="#666666",
        ).grid(row=4, column=0, columnspan=3, sticky="w", pady=(10, 8))

        buttons = ttk.Frame(self)
        buttons.grid(row=5, column=0, columnspan=3, sticky="ew")
        ttk.Button(buttons, text="Скопировать всё", command=self._copy_all).pack(side="left")
        ttk.Button(buttons, text="Готово", command=self.destroy).pack(side="right")

        self._hint = ttk.Label(self, text="", foreground="#1b5e20")
        self._hint.grid(row=6, column=0, columnspan=3, sticky="w", pady=(6, 0))

        self.bind("<Escape>", lambda _event: self.destroy())
        self.update_idletasks()
        try:
            x = parent.winfo_rootx() + max(0, (parent.winfo_width() - self.winfo_width()) // 2)
            y = parent.winfo_rooty() + max(0, (parent.winfo_height() - self.winfo_height()) // 3)
            self.geometry(f"+{x}+{y}")
        except Exception:
            pass
        self.grab_set()
        login_entry.focus_set()

    def _copy(self, value: str, message: str) -> None:
        try:
            self.clipboard_clear()
            self.clipboard_append(value)
            self._hint.configure(text=message)
        except Exception:
            self._hint.configure(text="Не удалось скопировать — выделите текст вручную")

    def _copy_all(self) -> None:
        self._copy(
            f"Логин: {self._login}\nПароль: {self._password}\nВход: {PANEL_URL}",
            "Логин и пароль скопированы",
        )


class AdminApp(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("Qcold Visit Bot — панель создателя")
        self.geometry("860x740")
        self.minsize(740, 660)
        self.configure(padx=12, pady=10)

        self.worker_var = tk.StringVar()
        self.key_var = tk.StringVar()
        self.id_var = tk.StringVar()
        self.name_var = tk.StringVar()
        self.acc_login_var = tk.StringVar()
        self.acc_name_var = tk.StringVar()
        self.status_var = tk.StringVar(value="Готово")

        self._build_menu()
        self._build_connection()
        self._build_tabs()
        self._build_status()

        self._load_into_form()
        self.after(150, self.refresh)

    # ---------- построение интерфейса ----------

    def _build_menu(self) -> None:
        menubar = tk.Menu(self)
        bot_menu = tk.Menu(menubar, tearoff=0)
        bot_menu.add_command(label="Добавить Telegram-админа", command=self._focus_add_form)
        bot_menu.add_command(label="Создать доступ в веб-панель", command=self._focus_account_form)
        bot_menu.add_command(label="Обновить список", command=self.refresh, accelerator="F5")
        bot_menu.add_separator()
        bot_menu.add_command(label="Выход", command=self.destroy)
        menubar.add_cascade(label="Бот", menu=bot_menu)
        self.config(menu=menubar)
        self.bind("<F5>", lambda _event: self.refresh())

    def _build_connection(self) -> None:
        frame = ttk.LabelFrame(self, text="Подключение к воркеру", padding=8)
        frame.pack(fill="x")
        frame.columnconfigure(1, weight=1)

        ttk.Label(frame, text="Адрес воркера:").grid(row=0, column=0, sticky="w", padx=(0, 6), pady=2)
        ttk.Entry(frame, textvariable=self.worker_var).grid(row=0, column=1, sticky="ew", pady=2)

        ttk.Label(frame, text="Ключ админа:").grid(row=1, column=0, sticky="w", padx=(0, 6), pady=2)
        ttk.Entry(frame, textvariable=self.key_var, show="•").grid(row=1, column=1, sticky="ew", pady=2)

        ttk.Button(frame, text="Сохранить", command=self._on_save).grid(row=0, column=2, rowspan=2, padx=(8, 0))

    def _build_tabs(self) -> None:
        self.notebook = ttk.Notebook(self)
        self.notebook.pack(fill="both", expand=True, pady=(10, 0))

        self.tab_telegram = ttk.Frame(self.notebook, padding=8)
        self.tab_panel = ttk.Frame(self.notebook, padding=8)
        self.notebook.add(self.tab_telegram, text="Telegram-админы")
        self.notebook.add(self.tab_panel, text="Веб-панель")

        self._build_admins(self.tab_telegram)
        self._build_add_form(self.tab_telegram)
        self._build_pending(self.tab_telegram)
        self._build_accounts(self.tab_panel)
        self._build_account_form(self.tab_panel)

    def _build_admins(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text="Администраторы (получают уведомления в Telegram)", padding=8)
        frame.pack(fill="both", expand=True)

        columns = ("id", "name", "added")
        self.admins_tree = ttk.Treeview(frame, columns=columns, show="headings", height=7)
        self.admins_tree.heading("id", text="Telegram ID")
        self.admins_tree.heading("name", text="Имя")
        self.admins_tree.heading("added", text="Добавлен")
        self.admins_tree.column("id", width=150, anchor="w")
        self.admins_tree.column("name", width=230, anchor="w")
        self.admins_tree.column("added", width=170, anchor="w")
        self.admins_tree.grid(row=0, column=0, sticky="nsew")
        frame.columnconfigure(0, weight=1)
        frame.rowconfigure(0, weight=1)

        scroll = ttk.Scrollbar(frame, orient="vertical", command=self.admins_tree.yview)
        scroll.grid(row=0, column=1, sticky="ns")
        self.admins_tree.configure(yscrollcommand=scroll.set)

        buttons = ttk.Frame(frame)
        buttons.grid(row=1, column=0, columnspan=2, sticky="ew", pady=(6, 0))
        ttk.Button(buttons, text="Обновить", command=self.refresh).pack(side="left")
        ttk.Button(buttons, text="Удалить выбранного", command=self._on_remove).pack(side="left", padx=(8, 0))

    def _build_add_form(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text="Добавить Telegram-администратора", padding=8)
        frame.pack(fill="x", pady=(10, 0))
        frame.columnconfigure(1, weight=1)
        frame.columnconfigure(3, weight=1)

        ttk.Label(frame, text="Telegram ID:").grid(row=0, column=0, sticky="w", padx=(0, 6))
        self.id_entry = ttk.Entry(frame, textvariable=self.id_var, width=20)
        self.id_entry.grid(row=0, column=1, sticky="ew", padx=(0, 12))

        ttk.Label(frame, text="Имя (необязательно):").grid(row=0, column=2, sticky="w", padx=(0, 6))
        self.name_entry = ttk.Entry(frame, textvariable=self.name_var)
        self.name_entry.grid(row=0, column=3, sticky="ew", padx=(0, 12))

        ttk.Button(frame, text="Добавить", command=self._on_add).grid(row=0, column=4)

        ttk.Label(
            frame,
            text="Нужен числовой ID пользователя Telegram. Человек должен хотя бы раз нажать /start в боте.",
            foreground="#666666",
        ).grid(row=1, column=0, columnspan=5, sticky="w", pady=(6, 0))

        self.id_entry.bind("<Return>", lambda _event: self._on_add())
        self.name_entry.bind("<Return>", lambda _event: self._on_add())

    def _build_pending(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text="Ожидают (писали боту, но пока не администраторы)", padding=8)
        frame.pack(fill="both", expand=True, pady=(10, 0))

        columns = ("id", "name", "at")
        self.pending_tree = ttk.Treeview(frame, columns=columns, show="headings", height=4)
        self.pending_tree.heading("id", text="Telegram ID")
        self.pending_tree.heading("name", text="Имя")
        self.pending_tree.heading("at", text="Когда писал")
        self.pending_tree.column("id", width=150, anchor="w")
        self.pending_tree.column("name", width=230, anchor="w")
        self.pending_tree.column("at", width=170, anchor="w")
        self.pending_tree.grid(row=0, column=0, sticky="nsew")
        self.pending_tree.bind("<Double-1>", lambda _event: self._use_pending())
        frame.columnconfigure(0, weight=1)
        frame.rowconfigure(0, weight=1)

        scroll = ttk.Scrollbar(frame, orient="vertical", command=self.pending_tree.yview)
        scroll.grid(row=0, column=1, sticky="ns")
        self.pending_tree.configure(yscrollcommand=scroll.set)

        ttk.Button(frame, text="Подставить выбранного в форму", command=self._use_pending).grid(
            row=1, column=0, sticky="w", pady=(6, 0)
        )

    def _build_accounts(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text="Доступы в веб-панель (журнал визитов)", padding=8)
        frame.pack(fill="both", expand=True)

        ttk.Label(
            frame,
            text=f"Админ входит на {PANEL_URL} по логину и паролю и видит журнал визитов с датами, "
                 "фильтром и VPN-плашками.",
            foreground="#666666",
            wraplength=760,
            justify="left",
        ).grid(row=0, column=0, columnspan=2, sticky="w", pady=(0, 6))

        columns = ("login", "name", "created", "last")
        self.accounts_tree = ttk.Treeview(frame, columns=columns, show="headings", height=8)
        self.accounts_tree.heading("login", text="Логин")
        self.accounts_tree.heading("name", text="Имя")
        self.accounts_tree.heading("created", text="Создан")
        self.accounts_tree.heading("last", text="Последний вход")
        self.accounts_tree.column("login", width=170, anchor="w")
        self.accounts_tree.column("name", width=180, anchor="w")
        self.accounts_tree.column("created", width=140, anchor="w")
        self.accounts_tree.column("last", width=140, anchor="w")
        self.accounts_tree.grid(row=1, column=0, sticky="nsew")
        frame.columnconfigure(0, weight=1)
        frame.rowconfigure(1, weight=1)

        scroll = ttk.Scrollbar(frame, orient="vertical", command=self.accounts_tree.yview)
        scroll.grid(row=1, column=1, sticky="ns")
        self.accounts_tree.configure(yscrollcommand=scroll.set)

        buttons = ttk.Frame(frame)
        buttons.grid(row=2, column=0, columnspan=2, sticky="ew", pady=(6, 0))
        ttk.Button(buttons, text="Обновить", command=self.refresh).pack(side="left")
        ttk.Button(buttons, text="Сбросить пароль", command=self._on_reset_account).pack(side="left", padx=(8, 0))
        ttk.Button(buttons, text="Удалить доступ", command=self._on_remove_account).pack(side="left", padx=(8, 0))

    def _build_account_form(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text="Создать доступ в веб-панель", padding=8)
        frame.pack(fill="x", pady=(10, 0))
        frame.columnconfigure(1, weight=1)
        frame.columnconfigure(3, weight=1)

        ttk.Label(frame, text="Логин (необязательно):").grid(row=0, column=0, sticky="w", padx=(0, 6))
        self.acc_login_entry = ttk.Entry(frame, textvariable=self.acc_login_var, width=20)
        self.acc_login_entry.grid(row=0, column=1, sticky="ew", padx=(0, 12))

        ttk.Label(frame, text="Имя (необязательно):").grid(row=0, column=2, sticky="w", padx=(0, 6))
        self.acc_name_entry = ttk.Entry(frame, textvariable=self.acc_name_var)
        self.acc_name_entry.grid(row=0, column=3, sticky="ew", padx=(0, 12))

        ttk.Button(frame, text="Создать доступ", command=self._on_create_account).grid(row=0, column=4)

        ttk.Label(
            frame,
            text="Пустой логин — сгенерируется автоматически (admin-xxxxxxxx). "
                 "Пароль на 18 символов генерируется сам и показывается один раз.",
            foreground="#666666",
        ).grid(row=1, column=0, columnspan=5, sticky="w", pady=(6, 0))

        self.acc_login_entry.bind("<Return>", lambda _event: self._on_create_account())
        self.acc_name_entry.bind("<Return>", lambda _event: self._on_create_account())

    def _build_status(self) -> None:
        self.status_label = ttk.Label(self, textvariable=self.status_var, anchor="w")
        self.status_label.pack(fill="x", pady=(8, 0))

    # ---------- конфиг и клиент ----------

    def _load_into_form(self) -> None:
        cfg = load_config()
        self.worker_var.set(cfg.get("worker_url", ""))
        self.key_var.set(cfg.get("admin_key", ""))

    def _client(self) -> ApiClient:
        url = normalize_url(self.worker_var.get())
        key = self.key_var.get().strip()
        if not url or not key:
            raise ApiError("Заполните адрес воркера и ключ админа")
        return ApiClient(url, key)

    def _set_status(self, text: str, error: bool = False) -> None:
        self.status_var.set(text)
        self.status_label.configure(foreground="#b00020" if error else "#1b5e20")

    def _error(self, message: str) -> None:
        self._set_status(message, error=True)
        messagebox.showerror("Ошибка", message, parent=self)

    def _run_async(self, func, on_success) -> None:
        self._set_status("Загрузка...")

        def worker() -> None:
            try:
                result = func()
            except Exception as exc:  # noqa: BLE001 - показываем текст ошибки в GUI
                self.after(0, lambda msg=str(exc): self._error(msg))
                return
            self.after(0, lambda res=result: on_success(res))

        threading.Thread(target=worker, daemon=True).start()

    def _on_save(self) -> None:
        save_config(self.worker_var.get(), self.key_var.get())
        self._set_status("Настройки сохранены")
        self.refresh()

    # ---------- действия: Telegram-админы ----------

    def _fetch_all(self):
        client = self._client()
        return client.list(), client.accounts()

    def refresh(self) -> None:
        try:
            self._client()
        except ApiError as exc:
            self._set_status(str(exc), error=True)
            return
        save_config(self.worker_var.get(), self.key_var.get())
        self._run_async(self._fetch_all, self._show_all)

    def _show_all(self, result) -> None:
        data, accounts = result
        self._show_data(data, set_status=False)
        self._show_accounts(accounts, set_status=False)
        self._set_status(
            f"Администраторов: {len(data.get('admins', []))}, "
            f"ожидающих: {len(data.get('pending', []))}, "
            f"доступов в панель: {len(accounts.get('accounts', []))}"
        )

    def _show_data(self, data: dict, set_status: bool = True) -> None:
        self.admins_tree.delete(*self.admins_tree.get_children())
        for admin in data.get("admins", []):
            self.admins_tree.insert(
                "", "end", iid=str(admin.get("id")),
                values=(admin.get("id", ""), admin.get("name") or "—", fmt_time(admin.get("addedAt", ""))),
            )
        self.pending_tree.delete(*self.pending_tree.get_children())
        for item in data.get("pending", []):
            self.pending_tree.insert(
                "", "end", iid=str(item.get("id")),
                values=(item.get("id", ""), item.get("name") or "—", fmt_time(item.get("at", ""))),
            )
        if set_status:
            self._set_status(
                f"Администраторов: {len(data.get('admins', []))}, ожидающих: {len(data.get('pending', []))}"
            )

    def _focus_add_form(self) -> None:
        self.notebook.select(self.tab_telegram)
        self.id_entry.focus_set()
        self.id_entry.selection_range(0, "end")

    def _on_add(self) -> None:
        user_id = self.id_var.get().strip()
        if not user_id.isdigit() or not (5 <= len(user_id) <= 20) or user_id.startswith("0"):
            self._error("Telegram ID должен быть числом из 5–20 цифр (например, 123456789)")
            return
        name = self.name_var.get().strip()
        try:
            client = self._client()
        except ApiError as exc:
            self._error(str(exc))
            return
        save_config(self.worker_var.get(), self.key_var.get())
        self._run_async(
            lambda: client.add(user_id, name),
            lambda data: self._after_add(user_id, data),
        )

    def _after_add(self, user_id: str, data: dict) -> None:
        self._show_data(data)
        self.id_var.set("")
        self.name_var.set("")
        self._set_status(f"Администратор {user_id} добавлен — теперь ему приходят визиты")

    def _on_remove(self) -> None:
        selection = self.admins_tree.selection()
        if not selection:
            self._error("Выберите администратора в списке")
            return
        user_id = str(selection[0])
        if not messagebox.askyesno("Удалить", f"Убрать {user_id} из администраторов?", parent=self):
            return
        try:
            client = self._client()
        except ApiError as exc:
            self._error(str(exc))
            return
        self._run_async(
            lambda: client.remove(user_id),
            lambda data: self._after_remove(user_id, data),
        )

    def _after_remove(self, user_id: str, data: dict) -> None:
        self._show_data(data)
        self._set_status(f"Администратор {user_id} удалён")

    def _use_pending(self) -> None:
        selection = self.pending_tree.selection()
        if not selection:
            self._error("Выберите строку в списке ожидающих")
            return
        values = self.pending_tree.item(selection[0], "values")
        self.id_var.set(str(values[0]))
        name = "" if values[1] == "—" else str(values[1])
        self.name_var.set(name)
        self._set_status(f"ID {values[0]} подставлен — нажмите «Добавить»")
        self.notebook.select(self.tab_telegram)
        self.id_entry.focus_set()

    # ---------- действия: доступы в веб-панель ----------

    def _show_accounts(self, data: dict, set_status: bool = True) -> None:
        self.accounts_tree.delete(*self.accounts_tree.get_children())
        for account in data.get("accounts", []):
            self.accounts_tree.insert(
                "", "end", iid=str(account.get("login")),
                values=(
                    account.get("login", ""),
                    account.get("name") or "—",
                    fmt_time(account.get("createdAt", "")),
                    fmt_time(account.get("lastLoginAt", "")),
                ),
            )
        if set_status:
            self._set_status(f"Доступов в веб-панель: {len(data.get('accounts', []))}")

    def _focus_account_form(self) -> None:
        self.notebook.select(self.tab_panel)
        self.acc_login_entry.focus_set()
        self.acc_login_entry.selection_range(0, "end")

    def _on_create_account(self) -> None:
        login = self.acc_login_var.get().strip().lower()
        if login and not LOGIN_RE.fullmatch(login):
            self._error("Логин: 3–32 символа, латиница, цифры, точка, дефис или подчёркивание")
            return
        name = self.acc_name_var.get().strip()
        if len(name) > 64:
            self._error("Имя слишком длинное (максимум 64 символа)")
            return
        try:
            client = self._client()
        except ApiError as exc:
            self._error(str(exc))
            return
        save_config(self.worker_var.get(), self.key_var.get())
        self._run_async(
            lambda: client.create_account(name, login),
            self._after_create_account,
        )

    def _after_create_account(self, data: dict) -> None:
        self._show_accounts(data, set_status=False)
        self.acc_login_var.set("")
        self.acc_name_var.set("")
        account = data.get("account", {})
        login = str(account.get("login", ""))
        password = str(data.get("password", ""))
        self._set_status(f"Доступ «{login}» создан")
        CredentialsDialog(self, "Доступ в веб-панель создан", login, password)

    def _on_reset_account(self) -> None:
        selection = self.accounts_tree.selection()
        if not selection:
            self._error("Выберите доступ в списке")
            return
        login = str(selection[0])
        if not messagebox.askyesno(
            "Сбросить пароль",
            f"Сбросить пароль для «{login}»?\nСтарый пароль и все активные сессии перестанут работать.",
            parent=self,
        ):
            return
        try:
            client = self._client()
        except ApiError as exc:
            self._error(str(exc))
            return
        self._run_async(
            lambda: client.reset_account(login),
            lambda data: self._after_reset_account(login, data),
        )

    def _after_reset_account(self, login: str, data: dict) -> None:
        self._show_accounts(data, set_status=False)
        password = str(data.get("password", ""))
        self._set_status(f"Пароль для «{login}» сброшен")
        CredentialsDialog(self, f"Новый пароль для «{login}»", login, password)

    def _on_remove_account(self) -> None:
        selection = self.accounts_tree.selection()
        if not selection:
            self._error("Выберите доступ в списке")
            return
        login = str(selection[0])
        if not messagebox.askyesno(
            "Удалить доступ",
            f"Удалить доступ «{login}» в веб-панель?\nАдмин больше не сможет войти в журнал визитов.",
            parent=self,
        ):
            return
        try:
            client = self._client()
        except ApiError as exc:
            self._error(str(exc))
            return
        self._run_async(
            lambda: client.remove_account(login),
            lambda data: self._after_remove_account(login, data),
        )

    def _after_remove_account(self, login: str, data: dict) -> None:
        self._show_accounts(data, set_status=False)
        self._set_status(f"Доступ «{login}» удалён")


def main() -> None:
    app = AdminApp()
    app.mainloop()


if __name__ == "__main__":
    main()
