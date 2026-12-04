# Catalog quality tests

Run locally from the repository root:

```bash
python -m unittest discover -s live-cardvault/tests -v
python -m py_compile live-cardvault/scripts/validate_catalog_import.py
```

The same checks run in GitHub Actions when catalog scripts, tests, or the import-manifest documentation change.
