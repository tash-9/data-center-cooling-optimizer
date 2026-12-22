from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
INNER = [
    APP / "application",
    APP / "data_access",
    APP / "domain",
    APP / "core",
]


def _py_files(folder: Path) -> list[Path]:
    return [path for path in folder.rglob("*.py") if path.is_file()]


def test_inner_layers_do_not_import_fastapi_or_presentation():
    for folder in INNER:
        for file in _py_files(folder):
            code = file.read_text(encoding="utf-8")
            assert "fastapi" not in code, f"{file} must not import FastAPI"
            assert "presentation" not in code, f"{file} must not import presentation"


def test_application_does_not_import_sqlite_or_database():
    for file in _py_files(APP / "application"):
        code = file.read_text(encoding="utf-8")
        assert "sqlite3" not in code, f"{file} must not import sqlite3"
        assert "app.database" not in code, f"{file} must not import database"
