# optimized.py: Option 1 - Top-k semantic retrieval using Gemini embeddings + local vector cache.
import glob
import hashlib
import json
import os
import re
import time
from pathlib import Path

import numpy as np
import requests

from baseline import SYSTEM_PROMPT, call_llm

BASE_DIR = Path(__file__).resolve().parent
GEMINI_EMBED_MODEL = os.getenv("GEMINI_EMBED_MODEL") or "gemini-embedding-001"
GEMINI_EMBED_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:embedContent"
EMBED_CACHE_PATH = BASE_DIR / "kb_embeddings.json"


def embed_text(text, task_type="RETRIEVAL_QUERY"):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set in environment or .env")

    url = GEMINI_EMBED_URL.format(model=GEMINI_EMBED_MODEL)
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    payload = {
        "content": {"parts": [{"text": text}]},
        "taskType": task_type,
    }
    response = requests.post(url, headers=headers, json=payload, timeout=60)
    if not response.ok:
        raise RuntimeError(f"Gemini Embed API error {response.status_code}: {response.text}")

    values = np.array(response.json()["embedding"]["values"], dtype=np.float32)
    norm = np.linalg.norm(values)
    return values / norm if norm > 0 else values


def load_kb_entries(kb_dir=None):
    kb_path = Path(kb_dir) if kb_dir else (BASE_DIR / "kb")
    entries = []
    for path in sorted(glob.glob(str(kb_path / "*"))):
        raw = open(path, encoding="utf-8").read().strip()
        entry_id = Path(path).stem
        topic = ""
        text = raw

        id_match = re.search(r"^-?\s*id:\s*(.+)$", raw, re.MULTILINE)
        topic_match = re.search(r"^\s*topic:\s*(.+)$", raw, re.MULTILINE)
        text_match = re.search(r"^\s*text:\s*(.+)$", raw, re.MULTILINE | re.DOTALL)

        if id_match:
            entry_id = id_match.group(1).strip()
        if topic_match:
            topic = topic_match.group(1).strip()
        if text_match:
            text = text_match.group(1).strip()

        doc_text = f"{topic}: {text}" if topic else text
        doc_hash = hashlib.sha256(doc_text.encode("utf-8")).hexdigest()
        entries.append({
            "id": entry_id,
            "topic": topic,
            "text": text,
            "doc_text": doc_text,
            "hash": doc_hash,
        })
    return entries


def build_or_load_index(entries):
    cache = {}
    if EMBED_CACHE_PATH.exists():
        saved = json.loads(EMBED_CACHE_PATH.read_text(encoding="utf-8"))
        if saved.get("model") == GEMINI_EMBED_MODEL:
            cache = saved.get("vectors", {})

    updated = False
    vectors = []
    new_cache = {}
    for entry in entries:
        cached = cache.get(entry["id"])
        if cached and cached.get("hash") == entry["hash"]:
            vec = np.array(cached["vector"], dtype=np.float32)
        else:
            vec = embed_text(entry["doc_text"], task_type="RETRIEVAL_DOCUMENT")
            updated = True
        vectors.append(vec)
        new_cache[entry["id"]] = {"hash": entry["hash"], "vector": vec.tolist()}

    if updated or not EMBED_CACHE_PATH.exists():
        EMBED_CACHE_PATH.write_text(
            json.dumps({"model": GEMINI_EMBED_MODEL, "vectors": new_cache}),
            encoding="utf-8",
        )
    return np.vstack(vectors)


def retrieve_top_k(question, entries, matrix, k=3):
    q_vec = embed_text(question, task_type="RETRIEVAL_QUERY")
    scores = matrix @ q_vec
    top_indices = np.argsort(scores)[::-1][:k]
    return [(entries[i], round(float(scores[i]), 4)) for i in top_indices]


def format_kb(scored_entries):
    return "\n".join(f"[{e['id']} | {e['topic']}] {e['text']}" for e, _ in scored_entries)


KB_ENTRIES = load_kb_entries()
KB_MATRIX = build_or_load_index(KB_ENTRIES)


def answer(question, k=3):
    start = time.time()
    matched = retrieve_top_k(question, KB_ENTRIES, KB_MATRIX, k=k)
    kb_context = format_kb(matched)
    text, tok_in, tok_out = call_llm(SYSTEM_PROMPT.format(kb=kb_context), question)
    return {
        "question": question,
        "answer": text,
        "input_tokens": tok_in,
        "output_tokens": tok_out,
        "latency_s": round(time.time() - start, 2),
        "retrieved_ids": [e["id"] for e, _ in matched],
        "top_scores": [s for _, s in matched],
    }


if __name__ == "__main__":
    questions_path = BASE_DIR / "eval" / "questions.txt"
    results_path = BASE_DIR / "results_optimized.json"
    questions = [q.strip() for q in open(questions_path, encoding="utf-8") if q.strip()]
    results = [answer(q) for q in questions]
    with open(results_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print("done:", len(results), "questions")
