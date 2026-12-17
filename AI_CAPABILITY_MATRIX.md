# AI capability matrix

Checked on 2026-12-17. Documented mechanisms describe vendor behavior. Local discovery, authentication, account entitlements, model access, connector permissions and data handling were unverified for every client.

| Client | Public instruction mechanism | Local evidence |
| --- | --- | --- |
| OpenAI Codex | Repository `AGENTS.md` and scoped overrides. [Codex instructions](https://developers.openai.com/codex/guides/agents-md) | `codex.exe` resolves. CLI startup and instruction loading untested. |
| ChatGPT | Project instructions and project sources. [ChatGPT Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | No separate ChatGPT project or account check. Supply approved text directly in an authorized session. |
| Claude models / Claude Code | Claude Code documents `CLAUDE.md` and imports, and describes reading `AGENTS.md` when directed. Other Claude surfaces need their own context delivery. [Claude Code memory](https://code.claude.com/docs/en/memory) · [Claude Code behavior](https://code.claude.com/docs/en/how-claude-code-works) | `claude.cmd` resolves. Local behavior untested. |
| Google Gemini | Gemini CLI defaults to `GEMINI.md` and documents configurable context filenames. Gemini Apps offers Gem instructions. [Gemini CLI](https://geminicli.com/docs/cli/gemini-md/) · [Gemini Apps](https://support.google.com/gemini/answer/15146780?hl=en) | Gemini command did not resolve. CLI, web and app compatibility remain unverified. |
| Google Antigravity | Workspace rules with documented customization discovery. [Antigravity discovery](https://antigravity.google/docs/customization-discovery/) | Historical installation report. Command did not resolve and GUI startup was not tested. |
| Future agents | Supply approved repository instructions and task packet explicitly. | No client assumed. |
| Human developers | Read repository Markdown and acknowledge task scope. | Files are available in the workspace. |

Read [AGENTS.md](AGENTS.md) directly or supply its approved text and the relevant portions of [project memory](PROJECT_MEMORY.md). For any future client verification, use a sanitized read-only task. Ask the client to identify the instruction source it loaded, summarize the task boundary and name the required approval conditions. Confirm separately that its tool permissions enforce the intended scope. Record the tested client version, behavior and limits without account details. Keep provider-specific configuration optional and refer back to the canonical file.
