# Contributing

Thanks for considering a contribution. This is a small, unofficial community
plugin. Issues and pull requests are welcome.

## Ground rules

- Keep the plugin a bundle of DeepSeek Harness host/client code; do not add
  third-party source code or assets unless the license is compatible with MIT
  and the required attribution is included.
- Do not add OpenAI, DeepSeek, or other third-party logos or imply official
  affiliation. Keep the notices in `NOTICE.md` accurate when adding references
  to other projects.
- The plugin already grants full file access and bypasses per-action approval.
  Be careful with new automatic actions or data flows; document any new
  permissions or network use.
- Never commit tokens, personal paths, session data, or credentials.

## Development

Requires Node.js 24 or newer for tests.

```sh
node --test
```

The host tests use fake permission and goal services. Changes to the host
protocol, goal behaviour, permission-preset handling, or deadline enforcement
should add or update a test. Client UI changes are not covered by the current
test harness; include the steps you used to verify them in a running DSH.

By contributing, you agree your contributions are licensed under the MIT
License in this repository.
