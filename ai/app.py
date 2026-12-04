import hmac
import os

from flask import Flask, jsonify, request

import rules

app = Flask(__name__)


def error(code, message, status):
    return jsonify(error={"code": code, "message": message}), status


class ValidationError(Exception):
    pass


def read_body(required, optional=(), enums=None):
    """Return the JSON body as a dict of strings, or raise ValidationError.

    required: non-empty strings; optional: strings or absent/null;
    enums: {field: allowed values}.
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
        if body[field] not in allowed:
            raise ValidationError(f"Field '{field}' must be one of {', '.join(allowed)}")
    return body


@app.errorhandler(ValidationError)
def validation_error(e):
    return error("VALIDATION_ERROR", str(e), 400)


@app.before_request
def require_internal_key():
    # Only the API may call /ai/* routes. /health stays open for Railway.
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


# The 3 AI routes. Today they answer with rules only (source = "RULES");
# the LLM comes on day 4. The API validates every answer with Zod.

@app.post("/ai/severity")
def severity():
    body = read_body(
        required=["title", "description", "category"],
        optional=["location"],
        enums={"category": rules.CATEGORIES},
    )
    result = rules.severity_from_rules(body["title"], body["description"], body["category"], body["location"])
    return jsonify(**result, source="RULES")


@app.post("/ai/checklist")
def checklist():
    body = read_body(
        required=["title", "description", "category", "severity"],
        enums={"category": rules.CATEGORIES, "severity": rules.SEVERITIES},
    )
    return jsonify(**rules.checklist_for(body["category"], body["severity"]), source="RULES")


@app.post("/ai/status-update")
def status_update():
    body = read_body(
        required=["ticket_ref", "status"],
        optional=["scheduled_window", "technician_name", "note"],
        enums={"status": rules.STATUSES},
    )
    result = rules.status_update_message(
        body["ticket_ref"], body["status"], body["scheduled_window"], body["technician_name"], body["note"]
    )
    return jsonify(**result, source="RULES")


if __name__ == "__main__":
    app.run(port=int(os.environ.get("AI_PORT", 5000)), debug=True)
