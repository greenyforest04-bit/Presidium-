"""Shared pytest configuration."""

import pytest


@pytest.fixture(scope="session")
def qt_application():
    """Optional Qt application, available only where PySide6 is installed."""
    pytest.importorskip("PySide6.QtWidgets")
    from PySide6.QtWidgets import QApplication

    app = QApplication.instance() or QApplication([])
    yield app
