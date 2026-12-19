# Security

## Built-in risk

`dsh-codex-persistent` deliberately adds a permission preset named `codex` that
combines `danger-full-access` with the `never` approval policy. A session using
that preset can run shell commands and write files without per-action approval.
The plugin can also start persistent goal rounds automatically.

Only use it in repositories and environments you trust. Review the model's
actions, keep backups or version control, and switch back to a confined
permission preset when you do not want an autonomous run. The plugin does not
add a sandbox or an undo mechanism; it uses the capabilities DSH already has.

## Reporting a vulnerability

Please report security issues that affect this plugin through GitHub's private
vulnerability reporting for the repository rather than a public issue. Do not
include API keys, tokens, personal data, or full session logs in the report.
We will acknowledge the report and coordinate disclosure as time allows.

For security issues in DeepSeek Harness itself, report them to the DeepSeek
Harness project. For issues in an optional separately installed Impeccable
skill, report them to that project.
