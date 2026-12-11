# AI Notes — Part B (Brew Buddy)

## 3 Places Where the AI Got Something Wrong or Sub-Optimal (and How We Caught & Fixed It)

1. **Defaulted to an unavailable Gemini model (`gemini-2.5-flash`) with opaque error handling**
   - **What happened:** The AI initially configured `baseline.py` to use `gemini-2.5-flash` and called `response.raise_for_status()`.
   - **How we caught it:** Running a single-question test threw `HTTPError: 404 Client Error: Not Found`. Querying the raw `generateContent` response body showed that `models/gemini-2.5-flash` was no longer available to new users and recommended `gemini-3.5-flash-lite`.
   - **How we fixed it:** Switched the default `GEMINI_MODEL` in `BrewBuddyPartB/baseline.py` to `gemini-3.5-flash-lite` and replaced `response.raise_for_status()` with an explicit check that raises `response.status_code` and `response.text` so API errors are immediately visible.

2. **Missing UTF-8 encoding when writing `results_baseline.json` on Windows**
   - **What happened:** The starter/baseline script wrote `results_baseline.json` with `open("results_baseline.json", "w")` and `ensure_ascii=False` without specifying `encoding="utf-8"`.
   - **How we caught it:** Before running the 15-question eval over the expanded KB (which includes `₹` and `–`), we noticed that Windows default locale encoding could raise a `UnicodeEncodeError` when writing non-ASCII characters.
   - **How we fixed it:** Updated `BrewBuddyPartB/baseline.py` to open `results_baseline.json` with `encoding="utf-8"` inside a `with` block (and did the same in `BrewBuddyPartB/optimized.py`).

3. **`ListModels` pagination missed embedding models, and `embedContent` omits token usage**
   - **What happened:** When checking available `embedContent` models via `v1beta/models`, the AI's first query omitted `pageSize=1000`, so the API returned only the first 50 `generateContent` models and printed `[]` for embeddings. Additionally, `embedContent` responses do not include `usageMetadata`.
   - **How we caught it:** Re-running `ListModels` with `pageSize=1000` revealed `models/gemini-embedding-001` and `models/gemini-embedding-2`, and inspecting `embedContent` output showed `results_optimized.json` only reflects `generateContent` LLM tokens.
   - **How we fixed it:** Selected `gemini-embedding-001`, cached KB vectors in `kb_embeddings.json` so KB docs are embedded only once, and explicitly estimated the small per-query embedding token cost (`~16` tokens/query) alongside LLM tokens in `README.md` for honest reporting.

---

## 1 Decision Made Against the AI's Suggestion (and Why)

- **Chose `gemini-embedding-001` semantic retrieval instead of hardcoded Hinglish synonyms + extra heuristics**
  - **What the AI suggested:** For Step 4, the AI initially proposed BM25 retrieval paired with a hardcoded Hinglish-to-English `SYNONYMS` dictionary (mapping words like `ghar -> home`, `kholne -> open`, `din -> day`), and also suggested stacking Skip-LLM rules and similarity-threshold bonuses immediately.
  - **My decision & why:** I rejected hardcoding Hinglish keywords because maintaining manual translation maps does not scale to unseen customer phrasing. Instead, I chose semantic retrieval with `gemini-embedding-001` (which matched both Hinglish eval questions `Q13` and `Q14` to the right KB entries `#1` with zero hardcoded rules) and skipped the bonus heuristics for now so the baseline-vs-retrieval comparison remains clean and focused.
