# External benchmarks (opt-in, not vendored)

PocketBrain can score itself against public retrieval and analogy datasets. Those datasets are **downloaded on demand** into `.bench-cache/` (gitignored). They are not committed to this MIT repository.

## Datasets

### SCAR

- Upstream: https://github.com/siyuyuan/scar
- File used: `release/system_analogy_en.json` (JSONL, 400 English scientific system analogies, 13 fields)
- License: the GitHub repo does not publish a standard SPDX license file. Treat SCAR as a research dataset, cite Yuan et al., Findings of EMNLP 2023, and do not redistribute the JSON from this repo.
- What PocketBrain measures: ingest `system_a` / `system_b`, domains, and structural mappings; run cross-domain recall; print Recall@5 and bridge hit rate.

### BEIR SciFact

- Upstream zip: https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/scifact.zip
- Size: about 5,183 scientific abstracts and 300 claim-verification queries
- License: SciFact abstracts are **ODC-By 1.0** (S2ORC). Claims and evidence annotations are **CC BY 4.0**. The BEIR Hugging Face card also labels the packaged set **CC BY-SA 4.0**. Because those terms are not MIT, the corpus is downloaded on demand and gitignored.
- What PocketBrain measures: ingest the full 5,183-abstract corpus, evaluate held-out test claims against `qrels/test.tsv`, print Recall@5, Recall@10, MRR, nDCG@10, and median query latency. Omitting `--limit` (or passing `--limit 300`) scores all 300 test claims. nDCG@10 uses linear gain matching pytrec_eval, so it can be compared with published BEIR BM25 nDCG@10 ≈ 0.665–0.679.

### LongMemEval-S

- Upstream: https://github.com/xiaowu0162/longmemeval
- Hugging Face: https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned (`longmemeval_s_cleaned.json`) or the original `longmemeval_s.json`
- License: this project treats LongMemEval data as **CC-BY-NC** for redistribution caution, which is why the file is downloaded on demand and gitignored rather than vendored into this MIT repo. Check the current Hugging Face card before reuse; some cards now declare MIT, but the runner still never commits the data.
- What PocketBrain measures: ingest multi-session turns with `session_id`, evaluate retrieval / knowledge-update / abstention questions, print Recall@5 and latency.
- If Hugging Face requires auth or the URL moves, download the JSON yourself and pass `--input <local-path>`.

### LoCoMo

- Upstream: https://github.com/snap-research/locomo
- File used: `data/locomo10.json` (10 long conversations)
- Download path: `.bench-cache/locomo/locomo10.json`
- License: research dataset from the LoCoMo paper. Download on demand; never commit the JSON.
- What PocketBrain measures: **pure retrieval** with zero LLM calls. Each conversation is ingested into its own SQLite database. Every dialogue turn is stored with speaker, session date/time, and text, tagged by `dia_id`. QA answers are never stored. Questions with ground-truth evidence `dia_id`s are scored with All-Evidence Recall@K (fraction of required evidence ids in the top-K), Any-Evidence Hit@K, and MRR. Overall numbers use the standard non-adversarial split (categories 1–4). Category 5 (adversarial) is reported separately when evidence ids exist.
- These retrieval numbers are **not** comparable to Mem0 / Mnemosyne / Zep end-to-end LLM QA judge scores.

## Usage

```bash
npm run bench:external -- --dataset scar --limit 50
npm run bench:external -- --dataset scifact --limit 300
npm run bench:external -- --dataset scifact
npm run bench:external -- --dataset locomo
npm run bench:external -- --dataset longmemeval --limit 20
npm run bench:external -- --dataset all --limit 100
npm run bench:external -- --dataset scar --download-only
npm run bench:external -- --dataset locomo --download-only
npm run bench:external -- --dataset longmemeval --input /path/to/longmemeval_s_cleaned.json --limit 20
```

`npm test` never downloads these datasets. Suite 12 covers the parsers with tiny synthetic records only.
