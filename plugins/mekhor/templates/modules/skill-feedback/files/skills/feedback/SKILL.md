---
name: feedback
description: Report a {{prefix}} skill, agent or hook that behaved badly, so the maintainers fix it instead of everyone working around it. Drafts an issue with what happened, what was expected and how to reproduce it, shows it, and files it on the {{prefix}} marketplace repo after approval. Use when someone says a skill did the wrong thing, an agent gave a bad answer, or a hook blocked something it shouldn't have.
argument-hint: "[what went wrong]"
---

Draft a report about a {{prefix}} plugin problem. Arguments: `$ARGUMENTS`

1. Work out from this conversation (and the arguments) which skill, agent or hook it was, what it
   did, and what the person expected. Ask at most two questions for what's missing.
2. Draft the issue:

```markdown
**Component:** <plugin>:<skill|agent|hook>  (version from the plugin's plugin.json)
**What happened:** <observed behaviour; exact error text if short>
**Expected:** <what should have happened>
**Repro:** <minimal steps or the command used>
**Context:** <OS, stack, tracker, code host>
```

3. **Leave out** code, ticket contents, customer data, names, tokens and internal URLs. Describe
   them generically instead ("a Jira ticket with an empty description").
4. Show the draft and ask before filing. On a yes, file it on `{{repoUrl}}`
   (`gh issue create --repo <owner/name> --title … --body-file <f> --label feedback` on GitHub).
   Without `gh` access, give the person the text and the URL to paste it into.
