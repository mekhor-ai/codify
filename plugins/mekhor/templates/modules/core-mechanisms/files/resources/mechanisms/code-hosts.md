# Talking to the code host

`scm.host` in `.claude/mekhor.json` picks the commands. Check the CLI is installed and signed in
before the first call (`gh auth status`, `glab auth status`, `az account show`); if it is not,
tell the person the one command that fixes it and stop that step, rather than falling back to
something unreviewed.

| Action | github (`gh`) | gitlab (`glab`) | azure-devops (`az repos`) |
|---|---|---|---|
| open PR | `gh pr create --base <b> --head <h> --title … --body-file <f> [--draft]` | `glab mr create --target-branch <b> --source-branch <h> --title … --description "$(cat <f>)"` | `az repos pr create --target-branch <b> --source-branch <h> --title … --description @<f>` |
| view PR | `gh pr view <n> --json number,title,body,headRefName,baseRefName,state,url` | `glab mr view <n> -F json` | `az repos pr show --id <n>` |
| PR diff | `gh pr diff <n>` | `glab mr diff <n>` | `git diff origin/<base>...origin/<head>` |
| review comments | `gh api repos/{owner}/{repo}/pulls/<n>/comments` plus `gh pr view <n> --json reviews,comments` | `glab api projects/:id/merge_requests/<n>/discussions` | `az repos pr thread list --id <n>` (via `az devops invoke` when the extension lacks it) |
| reply to a comment | `gh api repos/{owner}/{repo}/pulls/<n>/comments/<id>/replies -f body=…` | `glab api --method POST projects/:id/merge_requests/<n>/discussions/<d>/notes -f body=…` | `az devops invoke --area git --resource pullRequestThreadComments …` |
| reviewers | `--reviewer a,b` | `--reviewer a,b` | `--reviewers a b` |

`host: other` → push the branch, print the compare URL if the remote gives one, and give the
person the title and description to paste. Don't invent an API.

## Rules for every write

- **Never force-push, never push to the default branch, never merge.** The `guard_bash` hook
  blocks the destructive forms; these rules cover the rest.
- Push with `git push -u origin <branch>` only after the person approved opening the PR.
- PR descriptions are written to a temp file and passed by path, never inlined in a shell string,
  so quotes and backticks survive.
