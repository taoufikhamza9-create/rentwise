import hmac
import os

from flask import Flask, jsonify, request

import prompts
from llm import AIError, ask_json
from safety import unsafe_step

app = Flask(__name__)

# Allowed values, from the day-1 contract (same as the API and the database).
CATEGORIES = ["PLUMBING", "ELECTRICAL", "HVAC", "APPLIANCE", "LOCK_ACCESS", "STRUCTURAL", "GENERAL"]
SEVERITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"]
STATUSES = ["OPEN", "TROUBLESHOOTING", "SCHEDULED", "IN_PROGRESS", "RESOLVED", "CLOSED", "CANCELLED"]


def error(code, message, status):
    return jsonify(error={"code": code, "message": message}), status


class ValidationError(Exception):
    pass


def read_body(required, optional=(), enums=None):
    """Return the JSON body as a dict of strings, or raise ValidationError.

    required: non-empty strings; optional: strings or absent/null;
    enums: {field: allowed values} (an absent optional field is not checked).
    """
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ValidationError("Body must be a JSON object")

    body = {}
    for field in required:
        value = data.get(field)
        if not isinstance(value, str) or not value.strip():
            raise ValidationError(f"Field '{field}' is required (non-empty string)")
        body[field] = value.strip()
    for field in optional:
        value = data.get(field)
        if value is not None and not isinstance(value, str):
            raise ValidationError(f"Field '{field}' must be a string")
        body[field] = value.strip() if value else None

    for field, allowed in (enums or {}).items():
        if body[field] is not None and body[field] not in allowed:
            raise ValidationError(f"Field '{field}' must be one of {', '.join(allowed)}")
    return body


@app.errorhandler(ValidationError)
def validation_error(e):
    return error("VALIDATION_ERROR", str(e), 400)


@app.errorhandler(AIError)
def ai_error(e):
    # Any model problem: an error status, and the API uses its fallback.
    return error(e.code, str(e), e.status)


@app.before_request
def require_internal_key():
    # Only the API may call /ai/* routes. /health stays open for monitoring.
    if not request.path.startswith("/ai/"):
        return None

    expected = os.environ.get("INTERNAL_API_KEY", "")
    received = request.headers.get("X-Internal-Key", "")

    # Fail closed: if the key is not configured, reject every call.
    if not expected or not hmac.compare_digest(received, expected):
        return error("UNAUTHORIZED", "Invalid or missing internal key", 401)

    return None


@app.errorhandler(404)
def not_found(_e):
    return error("NOT_FOUND", "Route not found", 404)


@app.errorhandler(405)
def method_not_allowed(_e):
    return error("METHOD_NOT_ALLOWED", "Method not allowed", 405)


@app.errorhandler(500)
def internal_error(_e):
    return error("INTERNAL_ERROR", "Internal error", 500)


@app.get("/health")
def health():
    return jsonify(status="ok")


# The 3 AI routes. Flask checks the input, asks the model (Groq) and returns its JSON answer.
# The fallback rules live in the API, which also checks the answer with its Zod schemas.
# No GROQ_API_KEY, timeout, model error or non-JSON answer: an error status (see llm.py).

@app.post("/ai/severity")
def severity():
    body = read_body(
        required=["title", "description", "category"],
        optional=["location"],
        enums={"category": CATEGORIES},
    )
    return jsonify(ask_json(prompts.SEVERITY, body))


@app.post("/ai/checklist")
def checklist():
    body = read_body(
        required=["title", "description", "category", "severity"],
        enums={"category": CATEGORIES, "severity": SEVERITIES},
    )
    # Normal reasoning effort here: at "low", the model ignored the ban on the electrical panel.
    answer = ask_json(prompts.CHECKLIST, body, reasoning_effort="medium")
    word = unsafe_step(answer)
    if word:
        # Safety net: a dangerous step never reaches the tenant; the API shows its fixed checklist.
        app.logger.warning("Checklist refused: forbidden step (%s)", word)
        raise AIError("AI_UNSAFE_ANSWER", "AI checklist contains a step that is not safe for a tenant", 502)
    return jsonify(answer)


@app.post("/ai/status-update")
def status_update():
    body = read_body(
        required=["reference", "title", "to_status"],
        optional=["from_status", "technician_name", "scheduled_for", "note"],
        enums={"from_status": STATUSES, "to_status": STATUSES},
    )
    # Absent optional fields are left out: the model cannot "fill" a time or a name that is not there.
    return jsonify(ask_json(prompts.STATUS_UPDATE, {k: v for k, v in body.items() if v is not None}))


if __name__ == "__main__":
    app.run(port=int(os.environ.get("AI_PORT", 5000)), debug=True)
