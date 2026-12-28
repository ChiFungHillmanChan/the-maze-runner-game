#!/usr/bin/env python3
"""What a Claude cloud session may not do in this repository. PreToolUse hook.

A push or merge to main deploys, and GitHub's cloud proxy lets a session push to any branch. This stops the mistake; it
is not a security boundary. It does nothing on a person's own computer (CLAUDE_CODE_REMOTE is "true" only in the cloud).
Exit 2 blocks the call. Tests: python3 .claude/hooks/cloud_guard_test.py
"""
import json
import os
import re
import subprocess
import sys

PROTECTED = ("main", "master")
APPROVED = "OWNER_APPROVED_MERGE=1"
# Everything from `git` to the end of a simple command, also inside quotes (bash -c "git push ...").
PUSH = re.compile(r"\bgit((?:\s+(?:-[cC]\s+\S+|--?[a-zA-Z][\w-]*(?:=\S+)?))*)\s+push\b([^;&|\n)`]*)")
API_WRITE = re.compile(r"(?:-X|--method|--request)[\s=]*['\"]?(?:POST|PUT|PATCH|DELETE)\b|\s(?:-f|-F|-d|--field|--raw-field|--input|--data\S*|--json)[\s=]", re.I)
MERGE = re.compile(r"/pulls/\d+/merge\b|/merges\b")
MAIN_REF = re.compile(r"/git/refs/heads/(?:main|master)\b|/dispatches\b")
DEPLOY = re.compile(r"\b(?:wrangler|vercel)(?:@\S+)?\s+(?:[^;&|\n]*\s)?(?:deploy|rollback|promote|--prod)\b|\bgh\s+(?:workflow\s+run|release\s+create)\b")


def branch(folder):
    run = subprocess.run(["git", "-C", folder, "symbolic-ref", "--short", "-q", "HEAD"], capture_output=True, text=True)
    return run.stdout.strip()


def push_problem(command, folder):
    for options, rest in PUSH.findall(command):
        words = rest.replace('"', " ").replace("'", " ").split()
        flags = [w for w in words if w.startswith("-")]
        if any(re.match(r"--(force|mirror|all|branches|delete|prune)|-[a-zA-Z]*[fd]", f) for f in flags):
            return "force-pushes, deletes or pushes every branch"
        refs = [w for w in words if not w.startswith("-") and not re.match(r"\d*>", w)][1:]
        if any(r.startswith("+") for r in refs):
            return "force-pushes"
        where = re.search(r"-C\s+(\S+)", options)
        where = os.path.join(folder, where[1].strip("'\"")) if where else folder
        targets = [r.split(":")[-1].removeprefix("refs/heads/") for r in refs]
        if not refs or "HEAD" in targets:
            moved = re.search(r"\bgit\s+(?:checkout|switch)\s+(?:main|master)\b", command)
            targets.append("main" if moved else branch(where))
        if any(t in PROTECTED for t in targets):
            return "pushes to main"
    return None


def problem(tool, data, folder):
    if tool == "Bash":
        command = data.get("command", "")
        why = push_problem(command, folder)
        if why:
            return why
        if DEPLOY.search(command):
            return "deploys or releases"
        if re.search(r"\bgh\s+pr\s+merge\b", command) or (MERGE.search(command) and API_WRITE.search(command)):
            return None if APPROVED in command else "merges"
        if MAIN_REF.search(command) and API_WRITE.search(command):
            return "moves main or starts a workflow"
    elif re.match(r"mcp__.*github.*__", tool, re.I):
        name = tool.rsplit("__", 1)[1]
        if re.search(r"merge_pull|run_workflow|dispatch", name):
            return "merges or starts a workflow"
        if re.search(r"(create|update|delete|push)\w*_files?\b", name) and data.get("branch", "main") in PROTECTED:
            return "commits to main"
    return None


def main():
    if os.environ.get("CLAUDE_CODE_REMOTE") != "true":
        return 0
    try:
        call = json.load(sys.stdin)
        folder = call.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
        why = problem(call.get("tool_name", ""), call.get("tool_input") or {}, folder)
    except Exception as error:  # a guard that cannot read the call must not wave it through
        why = f"could not be checked ({type(error).__name__})"
    if not why:
        return 0
    print(f"BLOCKED: this {why}, and main deploys. In a cloud session, push a feature branch and open a draft PR "
          f"(gh api repos/OWNER/REPO/pulls). Only when the owner asked for the merge in this conversation: "
          f"{APPROVED} gh api -X PUT repos/OWNER/REPO/pulls/N/merge.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
