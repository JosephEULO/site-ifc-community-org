#!/usr/bin/env python3
"""Reorders a `wrangler d1 export` dump so it loads into a remote D1 database (DEV-PROD-001 Phase 2).

Why: remote D1 always enforces foreign keys, and an INSERT into a child table whose parent table has not been created
yet fails with "no such table: main.<parent>" (PRAGMA defer_foreign_keys does not help: it defers violations, not the
missing table). The export writes each table's CREATE followed by its rows, in an order where children can come before
their parents. SQLite accepts a CREATE TABLE that references a table created later, so the fix is to create every table
first.

Output order: PRAGMA statements (as they were), every CREATE TABLE, every other statement (the rows) in their original
order, then CREATE INDEX / TRIGGER / VIEW (as in the export, so no trigger fires during the load). Nothing is changed
inside a statement. With --strip-sqlite-sequence the dump's DELETE FROM / INSERT INTO sqlite_sequence statements are
left out and their (table, seq) pairs are written to a TSV, so the caller can restore them after the load; a pair is
only kept when the table name matches [A-Za-z_][A-Za-z0-9_]* and seq is a whole number.

The statement splitter respects '...' strings, "..." / `...` / [...] identifiers, -- and /* */ comments, and the
BEGIN ... END body of CREATE TRIGGER (CASE ... END inside it too).

Prints counts only (never SQL or values). Exits 1 if the statements out do not match the statements in.

Usage: d1-dump-prepare.py IN.sql OUT.sql SEQ.tsv [--strip-sqlite-sequence]
"""
import collections
import hashlib
import re
import sys

NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")
SEQ_INSERT = re.compile(
    r'INSERT\s+INTO\s+["`]?sqlite_sequence["`]?\s*(?:\(\s*["`]?name["`]?\s*,\s*["`]?seq["`]?\s*\)\s*)?'
    r"VALUES\s*\(\s*'([^']*)'\s*,\s*(\d+)\s*\)\s*;?\s*\Z",
    re.I | re.S,
)


def split_statements(text):
    """Yields each statement with its terminating ';' (text between statements, such as blank lines, is dropped)."""
    i, n, start = 0, len(text), 0
    depth, is_trigger, first_words = 0, None, []
    word = []

    def flush_word():
        nonlocal depth, is_trigger
        if not word:
            return
        w = "".join(word).upper()
        word.clear()
        if len(first_words) < 4:
            first_words.append(w)
            if len(first_words) >= 2 and is_trigger is None:
                fw = [x for x in first_words if x not in ("TEMP", "TEMPORARY")]
                if len(fw) >= 2:
                    is_trigger = fw[0] == "CREATE" and fw[1] == "TRIGGER"
        if is_trigger:
            if w in ("BEGIN", "CASE"):
                depth += 1
            elif w == "END":
                depth -= 1

    while i < n:
        c = text[i]
        if c.isalnum() or c == "_":
            word.append(c)
            i += 1
            continue
        flush_word()
        if c == "'" or c == '"' or c == "`":
            j = i + 1
            while j < n:
                if text[j] == c:
                    if j + 1 < n and text[j + 1] == c:
                        j += 2
                        continue
                    break
                j += 1
            i = j + 1
        elif c == "[":
            j = text.find("]", i + 1)
            i = n if j < 0 else j + 1
        elif c == "-" and text.startswith("--", i):
            j = text.find("\n", i)
            i = n if j < 0 else j + 1
        elif c == "/" and text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
        elif c == ";" and depth <= 0:
            stmt = text[start : i + 1].strip()
            if stmt and stmt != ";":
                yield stmt
            start = i + 1
            first_words.clear()
            is_trigger, depth = None, 0
            i += 1
        else:
            i += 1
    flush_word()
    rest = text[start:].strip()
    if rest:
        yield rest


def kind(stmt):
    head = re.sub(r"^(\s|--[^\n]*\n|/\*.*?\*/)+", "", stmt, flags=re.S)
    words = re.findall(r"[A-Za-z_]+", head[:120].upper())
    words = [w for w in words if w not in ("TEMP", "TEMPORARY")]
    if not words:
        return "other"
    if words[0] == "PRAGMA":
        return "pragma"
    if words[0] == "CREATE" and len(words) > 1:
        if words[1] == "TABLE":
            return "table"
        if words[1] in ("INDEX", "UNIQUE", "TRIGGER", "VIEW"):
            return "post"
        if words[1] == "VIRTUAL":
            return "table"
    if words[0] in ("INSERT", "DELETE", "UPDATE", "REPLACE"):
        target = re.search(r"(?:INTO|FROM|UPDATE|REPLACE\s+INTO)\s+[\"`\[]?([A-Za-z0-9_]+)", head[:200], re.I)
        if target and target.group(1).lower() == "sqlite_sequence":
            return "sqlite_sequence"
    return "data"


def table_name(stmt):
    m = re.match(r'\s*CREATE\s+(?:VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`\[]?([A-Za-z0-9_]+)', stmt, re.I)
    return m.group(1) if m else None


def main(argv):
    if len(argv) < 4:
        print(__doc__, file=sys.stderr)
        return 2
    src, dst, seq_out = argv[1], argv[2], argv[3]
    strip = "--strip-sqlite-sequence" in argv[4:]
    text = open(src, encoding="utf-8").read()
    stmts = list(split_statements(text))
    groups = collections.OrderedDict((k, []) for k in ("pragma", "table", "data", "sqlite_sequence", "post", "other"))
    for s in stmts:
        groups[kind(s)].append(s)
    # "other" (anything unrecognised) stays with the rows, in order.
    data = [s for s in stmts if kind(s) in ("data", "other")]

    # Children-before-parents in the original order: count only.
    order = [table_name(s) for s in groups["table"]]
    pos = {t: k for k, t in enumerate(order) if t}
    forward = 0
    for k, s in enumerate(groups["table"]):
        for ref in re.findall(r'REFERENCES\s+["`\[]?([A-Za-z0-9_]+)', s, re.I):
            if ref in pos and pos[ref] > k:
                forward += 1

    seq_pairs, seq_unparsed = [], 0
    if strip:
        for s in groups["sqlite_sequence"]:
            if re.match(r"\s*DELETE\s", s, re.I):
                continue
            m = SEQ_INSERT.match(s)
            if m and NAME.match(m.group(1)):
                seq_pairs.append((m.group(1), m.group(2)))
            else:
                seq_unparsed += 1
        kept_seq = []
    else:
        kept_seq = groups["sqlite_sequence"]

    out = groups["pragma"] + groups["table"] + data + kept_seq + groups["post"]
    # Same statements in and out, apart from the stripped sqlite_sequence ones.
    expected = [s for s in stmts if not (strip and kind(s) == "sqlite_sequence")]
    digest = lambda xs: hashlib.sha256("\x00".join(sorted(xs)).encode()).hexdigest()
    if len(out) != len(expected) or digest(out) != digest(expected):
        print("::error::Reordering changed the statements; refusing to load", file=sys.stderr)
        return 1
    with open(dst, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    with open(seq_out, "w", encoding="utf-8") as f:
        for name, seq in seq_pairs:
            f.write(f"{name}\t{seq}\n")
    print(
        f"Reordered: {len(stmts)} statements; PRAGMA {len(groups['pragma'])}, CREATE TABLE {len(groups['table'])}, "
        f"rows and other {len(data)}, sqlite_sequence {len(groups['sqlite_sequence'])}"
        f"{' (stripped)' if strip else ''}, indexes/triggers/views {len(groups['post'])}; "
        f"tables that referenced a later table: {forward}"
    )
    if strip:
        print(f"sqlite_sequence values saved for restore: {len(seq_pairs)}; not parsed: {seq_unparsed}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
