# baseline.py: the naive version. Sends the WHOLE knowledge base every time.
import glob, time, json, os
from pathlib import Path

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

GEMINI_MODEL = os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite"
GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

def load_kb():
    text = ""
    for path in sorted(glob.glob("kb/*")):
        text += open(path, encoding="utf-8").read() + "\n"
    return text

SYSTEM_PROMPT = """You are Brew Buddy, the friendly assistant for Daily Brew coffee.
Answer ONLY using the knowledge base below. If the answer is not in it, say you are not sure and offer to connect the customer to the support team.
Never give medical advice.

KNOWLEDGE BASE:
{kb}
"""

def call_llm(system, user):
    """Plug in your provider here (Claude, OpenAI, Gemini, Groq...).
    Must return: (answer_text, input_tokens, output_tokens).
    Most provider responses include token usage; use those numbers."""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set in environment or .env")

    url = GEMINI_API_URL.format(model=GEMINI_MODEL)
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    payload = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
    }

    response = requests.post(url, headers=headers, json=payload, timeout=60)
    if not response.ok:
        raise RuntimeError(f"Gemini API error {response.status_code}: {response.text}")
    data = response.json()

    candidates = data.get("candidates") or []
    parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
    answer_text = "".join(part.get("text", "") for part in parts).strip()

    usage = data.get("usageMetadata", {})
    input_tokens = int(usage.get("promptTokenCount", 0))
    output_tokens = int(usage.get("candidatesTokenCount", 0))
    return answer_text, input_tokens, output_tokens

def answer(question):
    kb = load_kb()
    start = time.time()
    text, tok_in, tok_out = call_llm(SYSTEM_PROMPT.format(kb=kb), question)
    return {"question": question, "answer": text,
            "input_tokens": tok_in, "output_tokens": tok_out,
            "latency_s": round(time.time() - start, 2)}

if __name__ == "__main__":
    questions = [q.strip() for q in open("eval/questions.txt", encoding="utf-8") if q.strip()]
    results = [answer(q) for q in questions]
    with open("results_baseline.json", "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print("done:", len(results), "questions")
