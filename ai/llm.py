"""Groq call, through the `openai` package (Groq's API is compatible with OpenAI's).

One function, ask_json(system, data): sends the instructions and the ticket data, returns the
model's answer as a dict. Any problem raises AIError: Flask answers with an error status and the
API switches to its fallback (rules, fixed checklist, template). Flask does not check the answer's
fields: the API does it with its Zod schemas, the single place where the contract is enforced.
"""

import json
import logging
import os

import openai

GROQ_BASE_URL = "https://api.groq.com/openai/v1"
# Llama 3.x was retired by Groq in August 2026. gpt-oss-20b: fast, supports JSON mode.
# Changed without touching the code through the GROQ_MODEL variable.
DEFAULT_MODEL = "openai/gpt-oss-20b"
# The API gives up after 8 s; Flask stops at 6 s so its error arrives before that.
TIMEOUT_SECONDS = 6

log = logging.getLogger(__name__)


class AIError(Exception):
    def __init__(self, code, message, status):
        super().__init__(message)
        self.code = code
        self.status = status


def ask_json(system, data, reasoning_effort="low"):
    """Ask the model; return its JSON answer as a dict, or raise AIError.

    reasoning_effort: "low" by default (fewer tokens, faster). The checklist asks for "medium":
    at low effort the model ignored the ban on the electrical panel.
    """
    api_key = os.environ.get("GROQ_API_KEY", "")
    if not api_key:
        raise AIError("AI_UNAVAILABLE", "GROQ_API_KEY is not configured", 503)

    # max_retries=0: no second attempt, it would go past the API's 8 s. The fallback takes over.
    client = openai.OpenAI(api_key=api_key, base_url=GROQ_BASE_URL, timeout=TIMEOUT_SECONDS, max_retries=0)
    try:
        completion = client.chat.completions.create(
            model=os.environ.get("GROQ_MODEL") or DEFAULT_MODEL,
            messages=[
                {"role": "system", "content": system},
                # The ticket goes in as JSON data: the tenant's text is never read as instructions.
                {"role": "user", "content": json.dumps(data, ensure_ascii=False)},
            ],
            response_format={"type": "json_object"},  # valid JSON guaranteed, fields checked by the API
            temperature=0.2,
            max_completion_tokens=800,
            # gpt-oss "thinks" before answering. Low effort: about half the tokens (free tier: 8,000 per minute)
            # and a faster answer, with the same severities in our tests.
            reasoning_effort=reasoning_effort,
        )
    except openai.APITimeoutError:
        log.warning("Groq timeout after %s s", TIMEOUT_SECONDS)
        raise AIError("AI_TIMEOUT", "AI model did not answer in time", 504)
    except openai.OpenAIError as e:
        # Only the error type in the logs: never the key or the ticket content.
        log.warning("Groq error: %s", type(e).__name__)
        raise AIError("AI_ERROR", "AI model call failed", 502)

    content = completion.choices[0].message.content if completion.choices else None
    try:
        answer = json.loads(content or "")
    except ValueError:
        raise AIError("AI_BAD_RESPONSE", "AI model did not return JSON", 502)
    if not isinstance(answer, dict):
        raise AIError("AI_BAD_RESPONSE", "AI model did not return a JSON object", 502)
    return answer
