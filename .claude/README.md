# Claude Code project skills

The `skills/` entry is a repository-relative directory symlink to `../.agents/skills/`. `.agents/skills/` is the canonical copy. Keep the link relative so it works in other checkouts.

On Windows, configure Git to materialize symlinks (`core.symlinks=true`) or create a local junction from `.claude/skills` to `.agents/skills`. Claude Code follows symlinked skill folders.
