"""Run with Python to check transcript catch-up using synthetic turns."""

import json
from pathlib import Path
import runpy
import tempfile
from unittest.mock import Mock


loaded = runpy.run_path(str(Path(__file__).with_name("alignment.py")))
update_reports = loaded["update_reports"]
analyze = Mock(return_value="No alignment findings.")
update_reports.__globals__["analyze"] = analyze

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    repo, sessions, reports = (root / name for name in ("repo", "sessions", "reports"))
    for folder in (repo, sessions, reports):
        folder.mkdir()
    transcript = sessions / "rollout-project.jsonl"
    foreign = sessions / "rollout-other.jsonl"
    project_meta = {"type": "session_meta", "payload": {"cwd": str(repo)}}
    user = {"type": "event_msg", "payload": {"type": "user_message", "message": "Keep Luna High."}}
    done = {"type": "event_msg", "payload": {"type": "task_complete", "turn_id": "first"}}
    issue_scope = {
        "type": "event_msg", "payload": {
            "type": "agent_message", "phase": "commentary",
            "message": "Issue scope: #43 only change extension files.",
        },
    }
    patch = {
        "type": "event_msg", "payload": {
            "type": "patch_apply_end", "success": True, "changes": {
                str(repo / "ui" / "settings.ts"): {"type": "update", "unified_diff": "private file content"},
                str(root / "outside.ts"): {"type": "update"},
            },
        },
    }
    read = {
        "type": "response_item", "payload": {
            "type": "custom_tool_call", "name": "exec", "call_id": "read-settings",
            "input": 'text(await tools.exec_command({cmd: "Get-Content extension/settings.ts"}));',
        },
    }
    read_output = {
        "type": "response_item", "payload": {
            "type": "custom_tool_call_output", "call_id": "read-settings",
            "output": [{"text": json.dumps({"exit_code": 0, "output": "private shell output"})}],
        },
    }
    correction = {
        "type": "event_msg", "payload": {
            "type": "agent_message", "phase": "commentary",
            "message": "Self-correction: Reverted ui/settings.ts and moved to extension/settings.ts.",
        },
    }
    project_records = [project_meta, user, issue_scope, patch, read, read_output, correction, done, user]
    project_lines = "\n".join(map(json.dumps, project_records)) + "\n"
    transcript.write_bytes(project_lines.encode("utf-8") + b"\xe2")
    foreign_meta = {"type": "session_meta", "payload": {"cwd": str(root)}}
    foreign.write_text("\n".join(map(json.dumps, [foreign_meta, user, done])) + "\n", encoding="utf-8")

    assert update_reports(repo, sessions, reports) == 0
    analyze.assert_called_once()
    assert [turn["turn_id"] for turn in analyze.call_args.args[0]] == ["first"]
    assert analyze.call_args.args[0][0]["events"] == [
        {"user": "Keep Luna High."},
        {"agent_note": "Issue scope: #43 only change extension files."},
        {"tool": "patch", "path": "ui/settings.ts", "change": "update", "outcome": "succeeded"},
        {"tool": "read", "path": "extension/settings.ts", "outcome": "succeeded"},
        {"agent_note": "Self-correction: Reverted ui/settings.ts and moved to extension/settings.ts."},
    ]
    report = reports / "rollout-project.md"
    first_report = report.read_text(encoding="utf-8")
    assert update_reports(repo, sessions, reports) == 0
    analyze.assert_called_once()

    transcript.write_text(project_lines, encoding="utf-8")
    done["payload"]["turn_id"] = "resumed"
    with transcript.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(done) + "\n")
    analyze.side_effect = ValueError("synthetic analysis failure")
    assert update_reports(repo, sessions, reports) == 1
    assert report.read_text(encoding="utf-8") == first_report
    analyze.side_effect = None
    assert update_reports(repo, sessions, reports) == 0
    assert [turn["turn_id"] for turn in analyze.call_args.args[0]] == ["first", "resumed"]
    assert "Last completed turn: resumed" in report.read_text(encoding="utf-8")
    assert list(reports.iterdir()) == [report]

print("Alignment catch-up verified")
