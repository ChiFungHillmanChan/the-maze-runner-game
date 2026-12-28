# Claude rules for maze-runner

## Risky commands: hold them for review, keep working

Never run these yourself, and never leave one sitting in a permission prompt. A prompt blocks the whole session until the owner comes back.

- **Database migrations:** `prisma migrate deploy|dev|reset`, `db:migrate`, `alembic upgrade`, `manage.py migrate`, or any other `migrate`. Read-only `prisma migrate diff` and `prisma migrate status` are fine.
- **Git that throws work away:** `git reset --hard`, `git clean`, `git checkout -- .` / `git restore .`, `git push --force` (including `--force-with-lease`).

When a task needs one:

1. **Stop that step only.** Don't run it and don't trigger the prompt.
2. **Write it down for review:** the exact command, the folder, why it is needed, and what it would change. Put it under **Waiting for your review** in your report, and mark that task blocked with the reason.
3. **Carry on with the rest of the job**, meaning every part that doesn't depend on that step. Stop only when everything left depends on it, and say so.

To delete files without a prompt, use `git rm <file>` for a tracked file, or `rm` (no `-r`/`-f`) for a single file. For scratchpad or `/tmp` cleanups, use literal paths or variables set on the same command line.

## Heavy checks run off this Mac

- Do not run `npm test`, `npm run typecheck`, `npm run build`, headless browsers or simulations on the owner's Mac.
- Push a feature branch and open a draft PR. Its GitHub check runs the typecheck, the full test suite and the build.
- For anything that check does not cover, use a Claude cloud session. Its prompt must stand alone: branch, commands, what counts as a pass, what to report.
- On the Mac only: checks through the Claude in Chrome extension, and checks that need its own software or computer use. One test Chrome at a time.
- Report the counts and exit codes you read. A run that started is not a pass.
- This approves no merge, deploy or push to `main`.

## Production and permissions

Proceed independently within the authorized scope. Keep the following production boundaries.

- **`main` on GitHub.** This repo is public, so never push, force-push or merge to `main` unless the owner asked in this conversation. Work on a branch and open a PR.
- **Secrets.** Never commit keys, tokens, `.env` files or personal data, because every commit is public. The same goes for local paths and usernames in committed docs.
- **Releases and deployments.** A push or merge to `main` can deploy to Cloudflare automatically after checks pass. Treat it as a production action. Require the owner's explicit authorization in the current conversation for that change. Only the owner may start a manual release or deployment.

## Claude cloud sessions

A cloud session is a fresh Ubuntu VM with a clone of this repo and nothing from anyone's computer. Use the **Default** environment. No secret and no extra domain is needed.

- **Start one** at claude.ai/code or in the mobile app: pick this repo and a branch. From a terminal in a checkout of this repo: push the branch, then `claude --cloud "<task>"`.
- **It prepares itself.** `.claude/hooks/cloud-session-start.sh` puts Node 24 on the PATH, gives Node the 4 GB heap that the suite needs, sets `CI` (a test then gets 20 s, as on GitHub, not 5 s) and `CHROME`, and runs `npm ci`. If it says that it failed, read `/tmp/cloud-session-start.log` first.
- **Checks:** `npm run typecheck`, `npm test`, `npm run build`. The full suite takes over 20 minutes, so run it in the background, wait for its exit code and quote the counts. While you work, run the files you touched: `npx vitest run <path>`.
- **The VM has no graphics card.** The game draws in software there, so `scripts/smoke.mjs` can time out with nothing broken. Check looks and speed on a computer with a graphics card.
- **Finish on a branch.** Push `claude/…` or a feature branch and open a draft PR with `gh api repos/{owner}/{repo}/pulls -f title=… -f head=… -f base=main -f body=… -F draft=true`, because `gh pr` does not work there. `.claude/hooks/cloud-guard.py` refuses a push to `main`, a force-push, a deploy, and a merge that the owner did not ask for.
- **Back to a terminal:** `claude --teleport <session-id>`, in a clean checkout of this repo, signed in to the same Claude account, once the cloud branch is pushed. Only what was pushed survives the VM.

Keep this file and `AGENTS.md` the same.
