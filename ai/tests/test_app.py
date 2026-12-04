import pytest

from app import app

KEY = "test-key"

VALID = {
    "/ai/severity": {
        "title": "Fuite sous l'évier",
        "description": "De l'eau coule sous l'évier de la cuisine",
        "category": "PLUMBING",
        "location": "Cuisine",
    },
    "/ai/checklist": {
        "title": "Radiateur froid",
        "description": "Le radiateur du salon ne chauffe pas",
        "category": "HVAC",
        "severity": "HIGH",
    },
    "/ai/status-update": {
        "reference": "TCK-0042",
        "title": "Fuite sous l'évier",
        "from_status": "OPEN",
        "to_status": "SCHEDULED",
        "technician_name": None,
        "scheduled_for": None,
        "note": None,
    },
}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_KEY", KEY)
    return app.test_client()


def post(client, path, body):
    return client.post(path, json=body, headers={"X-Internal-Key": KEY})


def with_changes(path, **changes):
    return {**VALID[path], **changes}


# --- Security -------------------------------------------------------------

def test_health_is_open(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.get_json() == {"status": "ok"}


@pytest.mark.parametrize("path", VALID)
def test_ai_routes_require_the_key(client, path):
    res = client.post(path, json=VALID[path])
    assert res.status_code == 401
    assert res.get_json()["error"]["code"] == "UNAUTHORIZED"


@pytest.mark.parametrize("path", VALID)
def test_wrong_key_is_401(client, path):
    res = client.post(path, json=VALID[path], headers={"X-Internal-Key": "wrong"})
    assert res.status_code == 401


def test_key_not_configured_rejects_everything(client, monkeypatch):
    monkeypatch.delenv("INTERNAL_API_KEY")
    res = client.post("/ai/severity", json=VALID["/ai/severity"], headers={"X-Internal-Key": ""})
    assert res.status_code == 401


# --- Model not connected yet: valid input -> 503 AI_UNAVAILABLE -------------

@pytest.mark.parametrize("path", VALID)
def test_valid_input_answers_ai_unavailable(client, path):
    res = post(client, path, VALID[path])
    assert res.status_code == 503
    assert res.get_json()["error"]["code"] == "AI_UNAVAILABLE"


def test_status_update_optional_fields_can_be_absent(client):
    body = {"reference": "TCK-1", "title": "Porte", "to_status": "OPEN"}  # creation: no from_status
    assert post(client, "/ai/status-update", body).status_code == 503


# --- Validation ------------------------------------------------------------

@pytest.mark.parametrize("path, body", [
    ("/ai/severity", with_changes("/ai/severity", category=None)),            # missing category
    ("/ai/severity", with_changes("/ai/severity", title="   ")),              # blank title
    ("/ai/severity", with_changes("/ai/severity", category="GARDEN")),        # unknown category
    ("/ai/severity", with_changes("/ai/severity", location=12)),              # wrong type
    ("/ai/checklist", with_changes("/ai/checklist", severity="CRITICAL")),    # unknown severity
    ("/ai/checklist", with_changes("/ai/checklist", description=None)),       # missing description
    ("/ai/status-update", with_changes("/ai/status-update", reference=None)),  # missing reference
    ("/ai/status-update", with_changes("/ai/status-update", to_status="DONE")),     # unknown status
    ("/ai/status-update", with_changes("/ai/status-update", from_status="DONE")),   # unknown status
    ("/ai/status-update", with_changes("/ai/status-update", note=42)),         # wrong type
])
def test_invalid_input_is_400(client, path, body):
    res = post(client, path, body)
    assert res.status_code == 400
    assert res.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_old_field_names_are_refused(client):
    # Format before the contract fix: ticket_ref/status instead of reference/title/to_status.
    res = post(client, "/ai/status-update", {"ticket_ref": "TCK-1", "status": "OPEN"})
    assert res.status_code == 400


def test_non_json_body_is_400(client):
    res = client.post("/ai/severity", data="not json", headers={"X-Internal-Key": KEY})
    assert res.status_code == 400
    assert res.get_json()["error"]["code"] == "VALIDATION_ERROR"


# --- Errors stay JSON ------------------------------------------------------

def test_unknown_route_is_json_404(client):
    res = post(client, "/ai/unknown", {})
    assert res.status_code == 404
    assert res.get_json()["error"]["code"] == "NOT_FOUND"


def test_wrong_method_is_json_405(client):
    res = client.get("/ai/severity", headers={"X-Internal-Key": KEY})
    assert res.status_code == 405
    assert res.get_json()["error"]["code"] == "METHOD_NOT_ALLOWED"
