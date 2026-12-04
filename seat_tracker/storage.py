"""Read and write the project JSON files."""
import json
import os

def load_json(filepath, default_val):
    if os.path.exists(filepath):
        try:
            with open(filepath, "r") as f:
                return json.load(f)
        except Exception as err:
            print(f"⚠️ JSON load failure on {filepath}: {err}")
    return default_val

def save_json(filepath, data):
    with open(filepath, "w") as f:
        json.dump(data, f, indent=4)
