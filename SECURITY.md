# Security policy

Codify generates hooks that run on developers' machines and skills that drive an AI agent, so
security reports matter to us.

## Reporting a vulnerability

Please **don't open a public issue**. Report it privately through GitHub:
**Security → Report a vulnerability** on this repository. Include what's affected (the generator,
the dashboard, a generated hook or skill), how to reproduce it, and the impact you see.

We aim to acknowledge reports within 5 working days and to agree on a fix and disclosure date with
you.

## In scope

- The generator and the local onboarding dashboard (it listens on 127.0.0.1 with a per-launch token)
- Generated hooks: guards that can be bypassed, hooks that fail closed, command injection
- Generated skills that could be steered by untrusted content (tickets, PR comments, docs) into
  actions the organisation's autonomy settings don't allow

## Supported versions

Only the latest release receives fixes.
