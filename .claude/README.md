# Claude Code project skills

`.agents/skills/` is the canonical copy of the project skills. Claude Code reads them through `.claude/skills`, a relative directory symlink to `../.agents/skills/` that each checkout creates; it is not committed. Create it with `ln -s ../.agents/skills .claude/skills`.

On Windows, create a junction instead: `mklink /J .claude\skills .agents\skills`. Claude Code follows linked skill folders.
