#!/usr/bin/env python3
"""
Rebrand an upstream Craft Agents tree as Smith, from the rules in rules.py.

The rename is a script on purpose: when I take a newer Craft Agents release, I copy its tree in,
replay my own commits, and run this again. Every change it makes is a rule with a reason, so the
rules file is the record of what was renamed and why (docs/rebrand.md explains the process).

    python3 scripts/rebrand/rebrand.py            # dry run: what each rule would change
    python3 scripts/rebrand/rebrand.py --apply    # make the changes
    python3 scripts/rebrand/rebrand.py --leftovers  # visible "Craft" no rule covers

It's safe to run twice. A rule that finds nothing to do on a fresh upstream tree is reported as
STALE: upstream moved or reworded that spot, so the rule needs a look before the rebrand is done.
"""

from __future__ import annotations

import argparse
import fnmatch
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ASSETS = Path(__file__).resolve().parent / 'assets'


# ---------------------------------------------------------------------------------------------
# Rule kinds
# ---------------------------------------------------------------------------------------------

@dataclass
class Replace:
    """A pattern replaced in every file in scope. Patterns are regular expressions."""
    id: str
    pattern: str
    repl: object  # a string, or a function of the match, as re.sub takes
    why: str
    include: list[str] = field(default_factory=lambda: ['**'])
    exclude: list[str] = field(default_factory=list)
    #: After the rename the pattern is gone, so 0 matches is normal on a second run. On a fresh
    #: upstream tree it means the rule is out of date, unless this says it's optional.
    optional: bool = False
    #: Lines matching rules.KEEP (Craft Docs, the trademark notes) are left alone
    respect_keep: bool = True


@dataclass
class Edit:
    """An exact text change in one file. `old` must appear once; `new` marks it done."""
    id: str
    path: str
    old: str
    new: str
    why: str


@dataclass
class Move:
    """A file or folder renamed (git mv)."""
    id: str
    src: str
    dst: str
    why: str


@dataclass
class Asset:
    """A file replaced by one from scripts/rebrand/assets (logos and icons)."""
    id: str
    asset: str
    dst: str
    why: str


@dataclass
class Remove:
    """A tracked file or folder removed because it carries Craft's artwork and has no replacement."""
    id: str
    path: str
    why: str


# ---------------------------------------------------------------------------------------------
# Files
# ---------------------------------------------------------------------------------------------

def tracked_files() -> list[str]:
    out = subprocess.run(['git', 'ls-files', '-z', '.'], cwd=ROOT, capture_output=True, check=True).stdout
    return [p for p in out.decode().split('\0') if p and (ROOT / p).is_file()]


def matches(path: str, globs: list[str]) -> bool:
    return any(fnmatch.fnmatchcase(path, g) or fnmatch.fnmatchcase(path, g.removeprefix('**/')) for g in globs)


_text_cache: dict[str, str | None] = {}


def read_text(path: str) -> str | None:
    if path not in _text_cache:
        data = (ROOT / path).read_bytes()
        try:
            _text_cache[path] = None if b'\0' in data[:8192] else data.decode('utf-8')
        except UnicodeDecodeError:
            _text_cache[path] = None
    return _text_cache[path]


def write_text(path: str, text: str) -> None:
    (ROOT / path).write_text(text, encoding='utf-8')
    _text_cache[path] = text


def git(*args: str) -> None:
    subprocess.run(['git', *args], cwd=ROOT, check=True, capture_output=True)


# ---------------------------------------------------------------------------------------------
# Running rules
# ---------------------------------------------------------------------------------------------

@dataclass
class Result:
    rule: object
    status: str          # changed, would change, done, STALE
    detail: str = ''


def run_edit(rule: Edit, apply: bool) -> Result:
    if not (ROOT / rule.path).exists():
        return Result(rule, 'STALE', f'{rule.path} is missing')
    text = read_text(rule.path) or ''
    count = text.count(rule.old)
    if count == 1:
        if apply:
            write_text(rule.path, text.replace(rule.old, rule.new))
        return Result(rule, 'changed' if apply else 'would change', rule.path)
    if count > 1:
        return Result(rule, 'STALE', f'old text appears {count} times in {rule.path}')
    if rule.new and rule.new in text:
        return Result(rule, 'done', rule.path)
    return Result(rule, 'STALE', f'old text not found in {rule.path}')


def sub_lines(rx: re.Pattern, repl: str, text: str, keep: list[re.Pattern]) -> tuple[str, int]:
    """Like rx.subn, but lines that match a keep pattern are left as they are."""
    if not keep:
        return rx.subn(repl, text)
    out, total = [], 0
    for line in text.splitlines(keepends=True):
        if any(k.search(line) for k in keep):
            out.append(line)
            continue
        line, n = rx.subn(repl, line)
        out.append(line)
        total += n
    return ''.join(out), total


def run_replace(rule: Replace, files: list[str], excluded: list[str], keep: list[re.Pattern], apply: bool) -> Result:
    rx = re.compile(rule.pattern)
    keep = keep if rule.respect_keep else []
    total, touched = 0, []
    for path in files:
        if not matches(path, rule.include) or matches(path, rule.exclude) or matches(path, excluded):
            continue
        text = read_text(path)
        if text is None:
            continue
        new, n = sub_lines(rx, rule.repl, text, keep)
        if n:
            total += n
            touched.append(path)
            if apply:
                write_text(path, new)
    if total:
        shown = ', '.join(touched[:3]) + (f' and {len(touched) - 3} more' if len(touched) > 3 else '')
        return Result(rule, 'changed' if apply else 'would change', f'{total} in {len(touched)} files: {shown}')
    return Result(rule, 'done' if (rule.optional or already_rebranded()) else 'STALE', 'no matches')


def run_move(rule: Move, apply: bool) -> Result:
    src, dst = ROOT / rule.src, ROOT / rule.dst
    if src.exists() and not dst.exists():
        if apply:
            dst.parent.mkdir(parents=True, exist_ok=True)
            git('mv', rule.src, rule.dst)
            _text_cache.clear()
        return Result(rule, 'changed' if apply else 'would change', f'{rule.src} -> {rule.dst}')
    if dst.exists() and not src.exists():
        return Result(rule, 'done', rule.dst)
    return Result(rule, 'STALE', f'{rule.src} exists: {src.exists()}, {rule.dst} exists: {dst.exists()}')


def run_asset(rule: Asset, apply: bool) -> Result:
    src, dst = ASSETS / rule.asset, ROOT / rule.dst
    if not src.exists():
        return Result(rule, 'STALE', f'asset {rule.asset} is missing (run make_assets.py)')
    if dst.exists() and dst.read_bytes() == src.read_bytes():
        return Result(rule, 'done', rule.dst)
    if apply:
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        _text_cache.pop(rule.dst, None)
    return Result(rule, 'changed' if apply else 'would change', rule.dst)


def run_remove(rule: Remove, apply: bool) -> Result:
    if not (ROOT / rule.path).exists():
        return Result(rule, 'done', rule.path)
    if apply:
        git('rm', '-r', '-q', rule.path)
    return Result(rule, 'changed' if apply else 'would change', rule.path)


def already_rebranded() -> bool:
    """A tree the script has run on: the bundle ID is Smith's."""
    yml = ROOT / 'apps/electron/electron-builder.yml'
    return yml.exists() and 'com.thoughtgrain.smith' in yml.read_text()


def leftovers(files: list[str], excluded: list[str], keep: list[str]) -> list[str]:
    rx = re.compile(r'\bCraft(?:y)?\b')
    keep_rx = [re.compile(k) for k in keep]
    found = []
    for path in files:
        if matches(path, excluded):
            continue
        text = read_text(path)
        if text is None:
            continue
        for n, line in enumerate(text.splitlines(), 1):
            if rx.search(line) and not any(k.search(line) for k in keep_rx):
                found.append(f'{path}:{n}: {line.strip()[:140]}')
    return found


def main() -> int:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    sys.modules.setdefault('rebrand', sys.modules[__name__])  # rules.py imports the rule kinds from here
    import rules  # noqa: E402  (rules.py next to this file)

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--apply', action='store_true', help='make the changes (default is a dry run)')
    ap.add_argument('--leftovers', action='store_true', help='list visible "Craft" that no rule covers')
    ap.add_argument('--quiet', action='store_true', help='only print STALE rules and the summary')
    args = ap.parse_args()

    files = tracked_files()
    if args.leftovers:
        found = leftovers(files, rules.EXCLUDE + rules.LEFTOVER_SKIP, rules.KEEP)
        print('\n'.join(found) if found else 'No leftovers.')
        print(f'\n{len(found)} lines.')
        return 0

    results: list[Result] = []
    keep = [re.compile(k) for k in rules.KEEP]
    # Exact edits first: they're written against upstream text, before any pattern rewrites it
    for rule in rules.RULES:
        if isinstance(rule, Edit):
            results.append(run_edit(rule, args.apply))
    for rule in rules.RULES:
        if isinstance(rule, Replace):
            results.append(run_replace(rule, files, rules.EXCLUDE, keep, args.apply))
    for rule in rules.RULES:
        if isinstance(rule, Asset):
            results.append(run_asset(rule, args.apply))
        elif isinstance(rule, Remove):
            results.append(run_remove(rule, args.apply))
    # Moves last, so the rules above find files where upstream keeps them
    for rule in rules.RULES:
        if isinstance(rule, Move):
            results.append(run_move(rule, args.apply))

    for r in results:
        if args.quiet and r.status != 'STALE':
            continue
        print(f'{r.status:>12}  {r.rule.id}: {r.detail}')
    counts = {s: sum(r.status == s for r in results) for s in ('changed', 'would change', 'done', 'STALE')}
    print('\n' + ', '.join(f'{v} {k}' for k, v in counts.items() if v))
    if not args.apply and counts['would change']:
        print('Dry run. Run with --apply to make these changes.')
    return 1 if counts['STALE'] else 0


if __name__ == '__main__':
    sys.exit(main())
