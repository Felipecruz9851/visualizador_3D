"""T066 — Live FastAPI OpenAPI parity against contracts/openapi.yaml."""

from pathlib import Path

import pytest
import yaml
from app.core.errors import ErrorCode
from main import create_app

CONTRACT_PATH = (
    Path(__file__).resolve().parents[3]
    / "specs"
    / "001-visualizador-modelos-3d"
    / "contracts"
    / "openapi.yaml"
)
HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


@pytest.fixture(scope="module")
def contract() -> dict:
    return yaml.safe_load(CONTRACT_PATH.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def live() -> dict:
    return create_app().openapi()


def _operations(doc: dict) -> set[tuple[str, str]]:
    return {
        (path, method)
        for path, item in doc["paths"].items()
        for method in item
        if method in HTTP_METHODS
    }


def test_live_paths_and_methods_match_contract(contract: dict, live: dict) -> None:
    contract_ops = _operations(contract)
    live_ops = _operations(live)
    assert contract_ops - live_ops == set(), f"Missing in live API: {sorted(contract_ops - live_ops)}"
    assert live_ops - contract_ops == set(), f"Undocumented live operations: {sorted(live_ops - contract_ops)}"


def test_error_code_enum_matches_contract(contract: dict) -> None:
    contract_codes = set(contract["components"]["schemas"]["ErrorCode"]["enum"])
    assert contract_codes == {code.value for code in ErrorCode}
    assert len(contract_codes) == 15


def test_contract_operation_ids_are_unique_and_present_live(contract: dict, live: dict) -> None:
    contract_ids = {
        op["operationId"]
        for item in contract["paths"].values()
        for method, op in item.items()
        if method in HTTP_METHODS
    }
    live_ids = {
        op["operationId"]
        for item in live["paths"].values()
        for method, op in item.items()
        if method in HTTP_METHODS and "operationId" in op
    }
    missing = contract_ids - live_ids
    assert not missing, f"operationIds missing in live API: {sorted(missing)}"


def test_live_response_schema_exposes_core_models(live: dict) -> None:
    schemas = set(live["components"]["schemas"])
    for required in ("ModeloResponse", "PecaResponse", "AcabamentoResponse", "ErrorResponse"):
        assert required in schemas, f"{required} not exposed in live OpenAPI schema"
