#!/usr/bin/env python3
"""Tests of cloud-guard.py. Run: python3 .claude/hooks/cloud_guard_test.py"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

GUARD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cloud-guard.py")


class CloudGuard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.repos = {}
        for name in ("main", "feat/x"):
            folder = os.path.join(cls.temp.name, name.replace("/", "-"))
            subprocess.run(["git", "init", "-q", "-b", name, folder], check=True)
            cls.repos[name] = folder

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def code(self, data, tool="Bash", on="feat/x", remote="true", raw=None):
        if isinstance(data, str):
            data = {"command": data}
        call = raw if raw is not None else json.dumps({"tool_name": tool, "tool_input": data, "cwd": self.repos[on]})
        env = {**os.environ, "CLAUDE_CODE_REMOTE": remote}
        return subprocess.run([sys.executable, GUARD], input=call, text=True, capture_output=True, env=env).returncode

    def test_blocked(self):
        for command in (
            "git push origin main", "git push origin HEAD:main", "git push -u origin feat/x:refs/heads/main",
            "npm test && git push origin main", "bash -c 'git push origin main'", "git -c a=b push origin master",
            "git push --force origin feat/x", "git push -uf origin feat/x", "git push origin +feat/x",
            "git push --force-with-lease", "git push origin --delete feat/x", "git push --all",
            "git checkout main && git push", "gh pr merge 5 --squash",
            "gh api -X PUT repos/o/r/pulls/5/merge", "gh api repos/o/r/merges -f base=main -f head=x",
            "gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=1", "gh workflow run deploy.yml",
            "gh api repos/o/r/actions/workflows/1/dispatches -f ref=main",
            "npx --yes wrangler@4.1.0 deploy", "vercel --prod", "npx vercel deploy --prebuilt",
        ):
            with self.subTest(command):
                self.assertEqual(self.code(command), 2)
        for command in ("git push", "git push origin", "git push origin HEAD", "git push -u origin HEAD 2>&1"):
            with self.subTest(command, on="main"):
                self.assertEqual(self.code(command, on="main"), 2)

    def test_allowed(self):
        for command in (
            "git push", "git push -u origin feat/x", "git push origin HEAD", "git push origin HEAD:feat/main-menu",
            "git push -u origin feat/x 2>&1 | tail -5", "git fetch origin main", "git log origin/main..HEAD",
            "git commit -m 'main menu'", "gh api repos/o/r/pulls -f head=feat/x -f base=main -F draft=true",
            "gh api repos/o/r/pulls/5/merge", "npm run build", "cat wrangler.jsonc",
            "OWNER_APPROVED_MERGE=1 gh api -X PUT repos/o/r/pulls/5/merge -f merge_method=squash",
        ):
            with self.subTest(command):
                self.assertEqual(self.code(command), 0)

    def test_github_tools(self):
        self.assertEqual(self.code({"pullNumber": 1}, tool="mcp__github__merge_pull_request"), 2)
        self.assertEqual(self.code({"branch": "main"}, tool="mcp__github__push_files"), 2)
        self.assertEqual(self.code({}, tool="mcp__github__create_or_update_file"), 2)
        self.assertEqual(self.code({"branch": "feat/x"}, tool="mcp__github__push_files"), 0)
        self.assertEqual(self.code({"base": "main"}, tool="mcp__github__create_pull_request"), 0)

    def test_own_computer_and_broken_input(self):
        self.assertEqual(self.code("git push origin main", remote=""), 0)
        self.assertEqual(self.code("", raw="not json"), 2)


if __name__ == "__main__":
    unittest.main()
