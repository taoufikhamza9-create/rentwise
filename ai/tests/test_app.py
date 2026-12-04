import re

import pytest

import rules
from app import app

KEY = "test-key"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_KEY", KEY)
    return app.test_client()


def post(client, path, body):
    return client.post(path, json=body, headers={"X-Internal-Key": KEY})


def severity_of(client, title, description, category="GENERAL"):
    res = post(client, "/ai/severity", {"title": title, "description": description, "category": category})
    assert res.status_code == 200
    return res.get_json()["severity"]


# --- Security -------------------------------------------------------------

def test_health_is_open(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.get_json() == {"status": "ok"}


@pytest.mark.parametrize("path", ["/ai/severity", "/ai/checklist", "/ai/status-update"])
def test_ai_routes_require_the_key(client, path):
    res = client.post(path, json={})
    assert res.status_code == 401
    assert res.get_json()["error"]["code"] == "UNAUTHORIZED"


# --- /ai/severity ----------------------------------------------------------

def test_severity_returns_the_contract(client):
    res = post(client, "/ai/severity", {
        "title": "Fuite sous l'évier",
        "description": "De l'eau stagne sous l'évier de la cuisine",
        "category": "PLUMBING",
        "location": "Cuisine",
    })
    assert res.status_code == 200
    data = res.get_json()
    assert set(data) == {"severity", "rationale", "risk_signals", "source"}
    assert data["severity"] in rules.SEVERITIES
    assert isinstance(data["rationale"], str) and data["rationale"]
    assert isinstance(data["risk_signals"], list)
    assert data["source"] == "RULES"


@pytest.mark.parametrize("title, description, category", [
    ("Prise", "Des étincelles sortent de la prise du salon", "ELECTRICAL"),
    ("Cuisine", "Il y a une odeur de gaz dans la cuisine", "GENERAL"),
    ("Salle de bain", "Fuite active, l'eau inonde la salle de bain", "PLUMBING"),
    ("Outlet", "SPARKS and smoke coming from the outlet", "ELECTRICAL"),
    ("Porte", "La porte ne ferme plus du tout", "LOCK_ACCESS"),
])
def test_hazards_are_urgent(client, title, description, category):
    assert severity_of(client, title, description, category) == "URGENT"


def test_hazard_is_never_low_even_in_wrong_category(client):
    # Category says cosmetic, text says danger: the text wins.
    assert severity_of(client, "Peinture", "Peinture abîmée près d'une prise avec un fil dénudé", "GENERAL") == "URGENT"


def test_spec_example_sink_is_high(client):
    # Example from the spec: water pooling under the sink, slow drip from the trap.
    desc = "Water pooling under the kitchen sink with a slow drip from the pipe trap"
    assert severity_of(client, "Kitchen sink", desc, "PLUMBING") == "HIGH"


def test_spec_scenario_radiator_is_high(client):
    assert severity_of(client, "Radiateur", "Le radiateur ne chauffe pas correctement", "HVAC") == "HIGH"


def test_slow_drip_is_medium(client):
    assert severity_of(client, "Robinet", "Le robinet goutte un peu", "PLUMBING") == "MEDIUM"


def test_cosmetic_is_low(client):
    data = post(client, "/ai/severity", {
        "title": "Peinture", "description": "Peinture écaillée dans le couloir", "category": "GENERAL",
    }).get_json()
    assert data["severity"] == "LOW"
    assert data["risk_signals"] == []


def test_accents_and_case_do_not_matter(client):
    assert severity_of(client, "PRISE", "ETINCELLES dans la prise", "ELECTRICAL") == "URGENT"


def test_electrical_default_is_medium(client):
    assert severity_of(client, "Prise", "La prise du salon a un souci", "ELECTRICAL") == "MEDIUM"


# --- /ai/checklist ---------------------------------------------------------

@pytest.mark.parametrize("category", rules.CATEGORIES)
@pytest.mark.parametrize("severity", rules.SEVERITIES)
def test_checklist_returns_the_contract(client, category, severity):
    res = post(client, "/ai/checklist", {
        "title": "t", "description": "d", "category": category, "severity": severity,
    })
    assert res.status_code == 200
    data = res.get_json()
    assert set(data) == {"steps", "safety_warnings", "source"}
    assert data["steps"] and all(isinstance(s, str) and s for s in data["steps"])
    assert data["safety_warnings"]
    assert data["source"] == "RULES"


def test_urgent_checklist_has_only_safety_steps(client):
    data = post(client, "/ai/checklist", {
        "title": "Prise", "description": "étincelles", "category": "ELECTRICAL", "severity": "URGENT",
    }).get_json()
    assert data["steps"] == rules.URGENT_STEPS
    assert not any("disjoncteur" in s for s in data["steps"])


# --- /ai/status-update -----------------------------------------------------

@pytest.mark.parametrize("status", rules.STATUSES)
def test_status_update_returns_the_contract(client, status):
    res = post(client, "/ai/status-update", {"ticket_ref": "TCK-0042", "status": status})
    assert res.status_code == 200
    data = res.get_json()
    assert set(data) == {"message", "source"}
    assert "TCK-0042" in data["message"]
    assert data["source"] == "RULES"


def test_scheduled_without_window_invents_no_time_or_name(client):
    message = post(client, "/ai/status-update", {"ticket_ref": "TCK-1", "status": "SCHEDULED"}).get_json()["message"]
    assert not re.search(r"\d{1,2}\s*[h:]\s*\d{0,2}", message)  # no hour like 14h or 14:00
    assert "Intervenant" not in message
    assert "dès qu'il sera fixé" in message


def test_scheduled_with_window_and_technician(client):
    message = post(client, "/ai/status-update", {
        "ticket_ref": "TCK-1", "status": "SCHEDULED",
        "scheduled_window": "mardi 9 décembre, 9h-12h", "technician_name": "Plomberie Atlas",
    }).get_json()["message"]
    assert "mardi 9 décembre, 9h-12h" in message
    assert "Plomberie Atlas" in message


def test_note_is_appended(client):
    message = post(client, "/ai/status-update", {
        "ticket_ref": "TCK-1", "status": "IN_PROGRESS", "note": "Pièce commandée.",
    }).get_json()["message"]
    assert "Pièce commandée." in message


# --- Validation ------------------------------------------------------------

@pytest.mark.parametrize("path, body", [
    ("/ai/severity", {"title": "t", "description": "d"}),                                   # missing category
    ("/ai/severity", {"title": "", "description": "d", "category": "GENERAL"}),             # empty title
    ("/ai/severity", {"title": "t", "description": "d", "category": "GARDEN"}),             # unknown category
    ("/ai/checklist", {"title": "t", "description": "d", "category": "HVAC", "severity": "CRITICAL"}),
    ("/ai/status-update", {"ticket_ref": "TCK-1", "status": "DONE"}),                      # unknown status
    ("/ai/status-update", {"ticket_ref": "TCK-1", "status": "SCHEDULED", "note": 42}),      # wrong type
])
def test_invalid_input_is_400(client, path, body):
    res = post(client, path, body)
    assert res.status_code == 400
    assert res.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_non_json_body_is_400(client):
    res = client.post("/ai/severity", data="not json", headers={"X-Internal-Key": KEY})
    assert res.status_code == 400
    assert res.get_json()["error"]["code"] == "VALIDATION_ERROR"
