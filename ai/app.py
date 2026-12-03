import hmac
import os

from flask import Flask, jsonify, request

app = Flask(__name__)


def error(code, message, status):
    return jsonify(error={"code": code, "message": message}), status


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


if __name__ == "__main__":
    app.run(port=int(os.environ.get("AI_PORT", 5000)), debug=True)
