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


@app.get("/health")
def health():
    return jsonify(status="ok")


if __name__ == "__main__":
    app.run(port=int(os.environ.get("AI_PORT", 5000)), debug=True)
