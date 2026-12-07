import json

import openai
import pytest

import llm
import prompts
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
    # Never call Groq from the tests: no key by default, and the model is faked where needed.
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_MODEL", raising=False)
    return app.test_client()


class FakeModel:
    """Stands in for openai.OpenAI: records the call, returns `content` or raises `error`."""

    def __init__(self, content=None, error=None):
        self.content, self.error = content, error
        self.client_kwargs, self.call = None, None
        self.chat = self
        self.completions = self

    def __call__(self, **kwargs):  # openai.OpenAI(...)
        self.client_kwargs = kwargs
        return self

    def create(self, **kwargs):  # client.chat.completions.create(...)
        self.call = kwargs
        if self.error:
            raise self.error
        message = type("Message", (), {"content": self.content})()
        choice = type("Choice", (), {"message": message})()
        return type("Completion", (), {"choices": [choice]})()


@pytest.fixture
def model(client, monkeypatch):
    """GROQ_API_KEY set and a fake model in place of Groq. Set model.content or model.error."""
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    fake = FakeModel()
    monkeypatch.setattr(llm.openai, "OpenAI", fake)
    return fake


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


# --- No GROQ_API_KEY: valid input -> 503 AI_UNAVAILABLE (the API uses its fallback) ---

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


# --- Model connected (fake Groq) --------------------------------------------

SEVERITY_ANSWER = {"severity": "HIGH", "rationale": "Fuite sous l'évier, l'eau peut abîmer le meuble.",
                   "risk_signals": ["WATER_LEAK"]}


@pytest.mark.parametrize("path, prompt", [
    ("/ai/severity", prompts.SEVERITY),
    ("/ai/checklist", prompts.CHECKLIST),
    ("/ai/status-update", prompts.STATUS_UPDATE),
])
def test_model_answer_is_returned_as_json(model, client, path, prompt):
    model.content = json.dumps(SEVERITY_ANSWER)
    res = post(client, path, VALID[path])
    assert res.status_code == 200
    assert res.get_json() == SEVERITY_ANSWER  # fields are checked by the API (Zod), not here

    system, user = model.call["messages"]
    assert system == {"role": "system", "content": prompt}
    assert json.loads(user["content"])["title"] == VALID[path]["title"]  # ticket sent as JSON data
    assert model.call["response_format"] == {"type": "json_object"}


def test_groq_client_settings(model, client, monkeypatch):
    model.content = "{}"
    post(client, "/ai/severity", VALID["/ai/severity"])
    assert model.client_kwargs["base_url"] == "https://api.groq.com/openai/v1"
    assert model.client_kwargs["api_key"] == "gsk_test"
    assert model.client_kwargs["timeout"] < 8  # answers before the API gives up
    assert model.client_kwargs["max_retries"] == 0
    assert model.call["model"] == llm.DEFAULT_MODEL
    assert model.call["reasoning_effort"] == "low"  # fewer tokens: stays under the free-tier limit

    monkeypatch.setenv("GROQ_MODEL", "qwen/qwen3.8-27b")
    post(client, "/ai/severity", VALID["/ai/severity"])
    assert model.call["model"] == "qwen/qwen3.8-27b"


def test_status_update_sends_no_empty_field(model, client):
    # scheduled_for and technician_name are null: they are not sent, so the model cannot fill them in.
    model.content = json.dumps({"title": "Intervention planifiée", "message": "x" * 20})
    post(client, "/ai/status-update", VALID["/ai/status-update"])
    sent = json.loads(model.call["messages"][1]["content"])
    assert sent == {"reference": "TCK-0042", "title": "Fuite sous l'évier", "from_status": "OPEN",
                    "to_status": "SCHEDULED"}


def test_model_timeout_is_504(model, client):
    model.error = openai.APITimeoutError.__new__(openai.APITimeoutError)
    res = post(client, "/ai/severity", VALID["/ai/severity"])
    assert res.status_code == 504
    assert res.get_json()["error"]["code"] == "AI_TIMEOUT"


def test_model_error_is_502(model, client):
    model.error = openai.OpenAIError("rate limited")
    res = post(client, "/ai/checklist", VALID["/ai/checklist"])
    assert res.status_code == 502
    assert res.get_json()["error"]["code"] == "AI_ERROR"


@pytest.mark.parametrize("content", ["pas du JSON", "", None, "[1, 2]", '"texte"'])
def test_answer_that_is_not_a_json_object_is_502(model, client, content):
    model.content = content
    res = post(client, "/ai/severity", VALID["/ai/severity"])
    assert res.status_code == 502
    assert res.get_json()["error"]["code"] == "AI_BAD_RESPONSE"


def test_invalid_input_never_reaches_the_model(model, client):
    model.content = "{}"
    assert post(client, "/ai/severity", with_changes("/ai/severity", category="GARDEN")).status_code == 400
    assert model.call is None


# --- Checklist: normal reasoning effort and safety net ------------------------

def checklist_answer(*texts):
    return json.dumps({"safety_warning": "Ne prenez aucun risque, attendez le technicien.",
                       "steps": [{"order": i + 1, "text": t} for i, t in enumerate(texts)]})


def test_checklist_uses_normal_reasoning_effort(model, client):
    model.content = checklist_answer("Vérifiez le thermostat.", "Prenez une photo.")
    assert post(client, "/ai/checklist", VALID["/ai/checklist"]).status_code == 200
    assert model.call["reasoning_effort"] == "medium"


@pytest.mark.parametrize("step", [
    "Réenclenchez le disjoncteur s'il a sauté.",
    "Ouvrez le TABLEAU ÉLECTRIQUE pour vérifier.",
    "Fermez le robinet de gaz.",
    "Démontez le cache du radiateur.",
    "Montez sur une échelle pour regarder.",
    "Si le radiateur est bloqué, essayez de le purger.",
    "Utilisez un déboucheur chimique en suivant les instructions.",
    "Ne touchez pas au disjoncteur.",  # refused too: the fixed checklist is safer than a doubt
])
def test_checklist_with_a_forbidden_step_is_502(model, client, step):
    model.content = checklist_answer("Vérifiez le thermostat.", step)
    res = post(client, "/ai/checklist", VALID["/ai/checklist"])
    assert res.status_code == 502
    assert res.get_json()["error"]["code"] == "AI_UNSAFE_ANSWER"


def test_safe_checklist_passes_even_if_the_warning_mentions_the_panel(model, client):
    # Only the steps are checked: the warning may say what NOT to do.
    model.content = json.dumps({"safety_warning": "Ne touchez jamais au tableau électrique.",
                                "steps": [{"order": 1, "text": "Quittez le logement et appelez le 15."},
                                          {"order": 2, "text": "Notez l'odeur de gaz pour le technicien."}]})
    assert post(client, "/ai/checklist", VALID["/ai/checklist"]).status_code == 200


def test_safety_net_is_only_on_the_checklist(model, client):
    model.content = json.dumps({"title": "Réparé", "message": "Le disjoncteur a été remplacé par le technicien."})
    assert post(client, "/ai/status-update", VALID["/ai/status-update"]).status_code == 200
