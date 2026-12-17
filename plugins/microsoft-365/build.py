"""Build the single-action pilot from a reviewed SDK snapshot. Run from the MCP root."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import struct
import subprocess
import urllib.request
import re
import zipfile

from jsonschema import Draft7Validator, FormatChecker

ROOT = Path(__file__).resolve().parent
SCHEMAS = {
    "manifest.json": ("app", "https://developer.microsoft.com/json-schemas/teams/v1.24/MicrosoftTeams.schema.json",
                      "e97ff2111791ead5a659c8824506fd8f5bf931026f6a855aaa91b90a5fb6cc22"),
    "declarativeAgent.json": ("agent", "https://developer.microsoft.com/json-schemas/copilot/declarative-agent/v1.9/schema.json",
                              "102abde77894ed0d30c5e097a1b17181a16527865fdcd2f824e2578799abd3a5"),
    "ai-plugin.json": ("plugin", "https://developer.microsoft.com/json-schemas/copilot/plugin/v2.4/schema.json",
                       "ea3016aa4917e1b714454a6a7be9444f8aa7a1923cba0a42343a6fd234a0eb00"),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def validate(name, document, cache):
    key, url, digest = SCHEMAS[name]
    require(document["$schema"] == url, "Unexpected schema")
    path = cache / (key + ".json")
    if not path.exists():
        with urllib.request.urlopen(url, timeout=20) as response:
            data = response.read()
        require(hashlib.sha256(data).hexdigest() == digest, "Review Microsoft schema update")
        path.write_bytes(data)
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == digest, "Schema cache mismatch")
    # Microsoft's published schemas use const, propertyNames and if/then.
    validator = Draft7Validator(json.loads(data), format_checker=FormatChecker())
    for error in validator.iter_errors(document):
        raise ValueError(f"{name} {error.json_path}: {error.message}")


def package(reference, cache):
    app, agent = (json.loads((ROOT / f).read_text(encoding="utf-8")) for f in ("manifest.json", "declarativeAgent.json"))
    require(app["copilotAgents"] == {"declarativeAgents": [{"id": "omophub", "file": "declarativeAgent.json"}]},
            "Unexpected agent reference")
    require(agent["actions"] == [{"id": "terminology", "file": "ai-plugin.json"}], "Unexpected actions")
    require(app["icons"] == {"color": "color.png", "outline": "outline.png"}, "Unexpected icons")
    tools = [t for t in json.loads((ROOT / "tools.json").read_text(encoding="utf-8")) if t["name"] == "get_concept"]
    require(len(tools) == 1 and tools[0]["inputSchema"]["required"] == ["concept_id"], "Tool drift")
    plugin = {
        "$schema": SCHEMAS["ai-plugin.json"][1],
        "schema_version": "v2.4", "name_for_human": "OMOPHub", "namespace": "omophub",
        "description_for_human": "Look up a medical concept by its OMOP ID.",
        "functions": [{"name": "get_concept"}],
        "runtimes": [{
            "type": "RemoteMCPServer",
            "auth": {"type": "OAuthPluginVault", "reference_id": reference},
            "spec": {"url": "https://mcp.omophub.com/mcp", "mcp_tool_description": {"tools": tools}},
            "run_for_functions": ["get_concept"],
        }],
    }
    files = {}
    for name, obj in zip(SCHEMAS, (app, agent, plugin)):
        validate(name, obj, cache)
        files[name] = (json.dumps(obj, indent=2) + "\n").encode()
    for name, path, width in [("outline.png", ROOT / "outline.png", 32),
                              ("color.png", ROOT / "color.png", 192)]:
        data = path.read_bytes()
        require(data.startswith(b"\x89PNG\r\n\x1a\n") and struct.unpack(">II", data[16:24]) == (width, width),
                f"{name} must be {width} square")
        files[name] = data
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in files.items():
            # ZipInfo otherwise records the build host in the central directory.
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3  # Unix
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    with zipfile.ZipFile(buffer) as archive:
        require(archive.testzip() is None and set(archive.namelist()) == set(files), "ZIP mismatch")
        for entry in archive.infolist():
            require(entry.create_system == 3 and entry.external_attr == 0o100644 << 16,
                    f"Unexpected ZIP metadata for {entry.filename}")
    return buffer.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--schemas", required=True, type=Path)
    parser.add_argument("--auth-config-id")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if bool(args.output) != bool(args.auth_config_id):
        parser.error("Provide both a Microsoft OAuth configuration ID and output path, or neither")
    if args.auth_config_id and not re.fullmatch(r"[A-Za-z0-9_-]{8,128}", args.auth_config_id):
        parser.error("Expected an OAuth registration reference, never a secret or token")
    subprocess.run(["node", "--import", "tsx", str(ROOT / "contract.mjs")], check=True)
    args.schemas.mkdir(exist_ok=True, parents=True)
    archive = package(args.auth_config_id or "<dry-run>", args.schemas)
    print("PASS Microsoft app, agent, plugin schemas and ZIP integrity")
    if args.output:
        with args.output.open("xb") as dest:
            dest.write(archive)
        print("Pilot ZIP", hashlib.sha256(archive).hexdigest())
    else:
        print("Dry run only. No installable ZIP until the Microsoft OAuth configuration is provided.")
