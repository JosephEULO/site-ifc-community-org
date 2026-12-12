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


IDENT = r'(?:"((?:[^"]|"")+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z0-9_]+))'
INSERT_HEAD = re.compile(r"\s*INSERT\s+(?:OR\s+[A-Za-z]+\s+)?INTO\s+(" + IDENT + r")\s*(\(([^)]*)\))?\s*VALUES\s*\(", re.I | re.S)


def unq(groups):
    """The identifier from IDENT's four alternatives, unquoted."""
    for g in groups:
        if g is not None:
            return g.replace('""', '"')
    return None


def ident_at(text):
    m = re.match(r"\s*" + IDENT, text)
    return (unq(m.groups()), m.end()) if m else (None, 0)


def split_top(text, sep=","):
    """Splits on sep outside quotes, brackets and parentheses."""
    parts, depth, i, n, start = [], 0, 0, len(text), 0
    while i < n:
        c = text[i]
        if c in "'\"`":
            j = i + 1
            while j < n:
                if text[j] == c:
                    if j + 1 < n and text[j + 1] == c:
                        j += 2
                        continue
                    break
                j += 1
            i = j + 1
            continue
        if c == "[":
            j = text.find("]", i + 1)
            i = n if j < 0 else j + 1
            continue
        if c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
        elif c == sep and depth == 0:
            parts.append(text[start:i])
            start = i + 1
        i += 1
    parts.append(text[start:])
    return parts


def matching_paren(text, open_at):
    """Index of the ')' closing the '(' at open_at, or -1."""
    depth, i, n = 0, open_at, len(text)
    while i < n:
        c = text[i]
        if c in "'\"`":
            j = i + 1
            while j < n:
                if text[j] == c:
                    if j + 1 < n and text[j + 1] == c:
                        j += 2
                        continue
                    break
                j += 1
            i = j + 1
            continue
        if c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return -1


def table_name(stmt):
    m = re.match(r"\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?(?:VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?" + IDENT, stmt, re.I)
    return unq(m.groups()) if m else None


def parse_table(stmt):
    """Columns, NOT NULL columns, the single-column primary key (or None) and foreign keys of a CREATE TABLE.
    Each foreign key is (child columns, parent table, parent columns or None for the parent's primary key)."""
    info = {"cols": [], "notnull": set(), "pk": None, "fks": []}
    o = stmt.find("(")
    c = matching_paren(stmt, o) if o >= 0 else -1
    if o < 0 or c < 0:
        return info
    for part in split_top(stmt[o + 1 : c]):
        p = part.strip()
        up = p.upper()
        m = re.match(r"(?:CONSTRAINT\s+\S+\s+)?(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK)\b", up)
        if m:
            kw = m.group(1).split()[0]
            if kw in ("PRIMARY", "FOREIGN"):
                k = p.find("(")
                k2 = matching_paren(p, k) if k >= 0 else -1
                cols = [ident_at(x)[0] for x in split_top(p[k + 1 : k2])] if k2 > 0 else []
                if kw == "PRIMARY":
                    info["pk"] = cols[0] if len(cols) == 1 else None
                    info["notnull"].update(x for x in cols if x)
                else:
                    r = re.search(r"REFERENCES\s+" + IDENT + r"\s*(\(([^)]*)\))?", p[k2:], re.I)
                    if r:
                        refs = [ident_at(x)[0] for x in split_top(r.group(6))] if r.group(6) else None
                        info["fks"].append((cols, unq(r.groups()[:4]), refs))
            continue
        name, _ = ident_at(p)
        if not name:
            continue
        info["cols"].append(name)
        if re.search(r"\bNOT\s+NULL\b", up) or re.search(r"\bPRIMARY\s+KEY\b", up):
            info["notnull"].add(name)
        if re.search(r"\bPRIMARY\s+KEY\b", up):
            info["pk"] = name
        r = re.search(r"\bREFERENCES\s+" + IDENT + r"\s*(\(([^)]*)\))?", p, re.I)
        if r:
            refs = [ident_at(x)[0] for x in split_top(r.group(6))] if r.group(6) else None
            info["fks"].append(([name], unq(r.groups()[:4]), refs))
    return info


def parse_insert(stmt):
    """(table, ident text, column-list text or None, columns or None, values) of a one-row INSERT, or None."""
    m = INSERT_HEAD.match(stmt)
    if not m:
        return None
    end = matching_paren(stmt, m.end() - 1)
    if end < 0 or not re.fullmatch(r"\s*;?\s*", stmt[end + 1 :]):
        return None
    cols = [ident_at(x)[0] for x in split_top(m.group(7))] if m.group(6) else None
    return {"table": unq(m.groups()[1:5]), "ident": m.group(1), "collist": m.group(6), "cols": cols,
            "values": split_top(stmt[m.end() : end])}


def is_null(v):
    return v.strip().upper() == "NULL"


def tarjan(nodes, edges):
    """Strongly connected components; edges[n] = set of nodes n points at."""
    index, low, stack, on, out, counter = {}, {}, [], set(), [], [0]
    sys.setrecursionlimit(max(10000, len(nodes) * 4))

    def visit(v):
        index[v] = low[v] = counter[0]
        counter[0] += 1
        stack.append(v)
        on.add(v)
        for w in edges.get(v, ()):
            if w not in index:
                visit(w)
                low[v] = min(low[v], low[w])
            elif w in on:
                low[v] = min(low[v], index[w])
        if low[v] == index[v]:
            comp = []
            while True:
                w = stack.pop()
                on.discard(w)
                comp.append(w)
                if w == v:
                    break
            out.append(comp)

    for v in nodes:
        if v not in index:
            visit(v)
    return out


def safe_name(n):
    return n if n and NAME.match(n) else "?"


def offline_check(sql_text):
    """Loads the prepared dump into an in-memory SQLite with foreign keys on and no deferral, statement by statement,
    the way the remote import behaved. Returns None or a safe error class."""
    import sqlite3

    con = sqlite3.connect(":memory:")
    con.isolation_level = None
    con.execute("PRAGMA foreign_keys=ON")
    try:
        for stmt in split_statements(sql_text):
            if re.match(r"\s*PRAGMA\s+defer_foreign_keys\b", stmt, re.I):
                continue
            con.execute(stmt)
    except sqlite3.Error as e:
        m = re.search(r"FOREIGN KEY constraint failed|no such (table|column): (main\.)?[A-Za-z_][A-Za-z0-9_]*|"
                      r"(UNIQUE|NOT NULL|CHECK|PRIMARY KEY) constraint failed|syntax error|already exists", str(e))
        return m.group(0) if m else type(e).__name__
    finally:
        con.close()
    return None


class Refuse(Exception):
    pass


def order_rows(tables, table_stmts, data):
    """Returns (row statements in load order, UPDATE statements to run after all rows, report)."""
    pos = {t: k for k, t in enumerate(tables)}
    infos = {t: parse_table(s) for t, s in zip(tables, table_stmts)}
    rows = collections.OrderedDict((t, []) for t in tables)
    other = []
    for s in data:
        ins = parse_insert(s)
        if ins and ins["table"] in rows:
            rows[ins["table"]].append([s, ins])
        else:
            other.append(s)

    edges = {t: set() for t in tables}
    forward_refs = 0
    for t in tables:
        for cols, parent, _ in infos[t]["fks"]:
            if parent in pos and parent != t:
                edges[t].add(parent)
                if pos[parent] > pos[t]:
                    forward_refs += 1

    report = {"forward_refs": forward_refs, "cycles": [], "self_tables": 0, "self_forward": 0, "nulled": 0}
    deferred = {}  # (table, column) -> "cycle" | "self"

    def deferrable(t, cols):
        info = infos[t]
        return len(cols) == 1 and cols[0] not in info["notnull"] and info["pk"] is not None

    # Cycles between tables: order the tables of a cycle by the edges that cannot be deferred (NOT NULL, several
    # columns, no single-column primary key), ties in export order; then leave every other edge of the cycle that
    # points at a later table empty on insert and set it after all rows.
    for comp in tarjan(tables, edges):
        if len(comp) < 2:
            continue
        comp.sort(key=pos.get)
        names = [safe_name(x) for x in comp]
        report["cycles"].append(names)
        members = set(comp)
        inner = [(t, cols, parent) for t in comp for cols, parent, _ in infos[t]["fks"] if parent in members and parent != t]
        hard = {t: set() for t in comp}
        for t, cols, parent in inner:
            if not deferrable(t, cols):
                hard[t].add(parent)
        indeg = {t: len(hard[t]) for t in comp}
        ready = sorted((t for t in comp if indeg[t] == 0), key=pos.get)
        corder = []
        while ready:
            x = ready.pop(0)
            corder.append(x)
            for t in comp:
                if x in hard[t]:
                    hard[t].discard(x)
                    indeg[t] -= 1
                    if indeg[t] == 0:
                        ready.append(t)
                        ready.sort(key=pos.get)
        if len(corder) != len(comp):
            raise Refuse("a cycle between tables " + ", ".join(names) + " cannot be broken: its foreign key columns"
                         " are NOT NULL, span several columns, or the table has no single-column primary key")
        cpos = {t: k for k, t in enumerate(corder)}
        for t, cols, parent in inner:
            if cpos[parent] > cpos[t]:
                deferred[(t, cols[0])] = "cycle"
                edges[t].discard(parent)

    # Self-references: rows pointing at a row that comes later in the same table.
    for t in tables:
        for cols, parent, refs in infos[t]["fks"]:
            if parent != t or len(cols) != 1:
                continue
            report["self_tables"] += 1
            refcol = (refs[0] if refs else infos[t]["pk"]) or "rowid"
            seen, forward = set(), 0
            for row in rows[t]:
                ins = row[1]
                names = ins["cols"] or infos[t]["cols"]
                vals = dict(zip(names, ins["values"]))
                v = vals.get(cols[0])
                if v is not None and not is_null(v) and v.strip() not in seen:
                    forward += 1
                    row.append(cols[0])
                if refcol in vals:
                    seen.add(vals[refcol].strip())
            report["self_forward"] += forward
            if forward:
                if not deferrable(t, cols):
                    raise Refuse(f"table {safe_name(t)} has {forward} rows pointing at a later row and the column cannot be"
                                 " left empty first (NOT NULL or no single-column primary key)")
                deferred[(t, cols[0])] = "self"

    # Tables parents first (Kahn's algorithm on the remaining edges), ties in export order.
    indeg = {t: 0 for t in tables}
    children = {t: [] for t in tables}
    for t in tables:
        for p in edges[t]:
            indeg[t] += 1
            children[p].append(t)
    ready = sorted((t for t in tables if indeg[t] == 0), key=pos.get)
    order = []
    while ready:
        t = ready.pop(0)
        order.append(t)
        for c in children[t]:
            indeg[c] -= 1
            if indeg[c] == 0:
                ready.append(c)
                ready.sort(key=pos.get)
    if len(order) != len(tables):
        raise Refuse("the foreign keys still form a cycle after breaking the deferrable ones")

    out, updates = [], []
    for t in order:
        info = infos[t]
        for row in rows[t]:
            stmt, ins = row[0], row[1]
            cols_here = [c for (tt, c), why in deferred.items() if tt == t and (why == "cycle" or c in row[2:])]
            if not cols_here:
                out.append(stmt)
                continue
            names = ins["cols"] or info["cols"]
            if len(names) != len(ins["values"]) or info["pk"] not in names:
                raise Refuse(f"a row of {safe_name(t)} needs its reference set after the load but could not be read")
            vals = list(ins["values"])
            pk_val = vals[names.index(info["pk"])].strip()
            for c in cols_here:
                k = names.index(c)
                if is_null(vals[k]):
                    continue
                updates.append(f'UPDATE {ins["ident"]} SET "{c}" = {vals[k].strip()} WHERE "{info["pk"]}" = {pk_val};')
                vals[k] = "NULL"
                report["nulled"] += 1
            head = f'INSERT INTO {ins["ident"]}' + (f' {ins["collist"]}' if ins["collist"] else "")
            out.append(f"{head} VALUES({','.join(vals)});")
    report["tables_with_rows"] = sum(1 for t in tables if rows[t])
    return out + other, updates, report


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
    data = [s for s in stmts if kind(s) in ("data", "other")]
    tables = [table_name(s) for s in groups["table"]]

    try:
        rows, updates, rep = order_rows(tables, groups["table"], data)
    except Refuse as e:
        print(f"::error::Not loading: {e}", file=sys.stderr)
        return 1
    if len(rows) != len(data):
        print("::error::Reordering lost or added rows; refusing to load", file=sys.stderr)
        return 1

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

    out = groups["pragma"] + groups["table"] + rows + updates + kept_seq + groups["post"]
    # Same statements in and out, apart from stripped sqlite_sequence statements and the rewritten rows.
    if not rep["nulled"]:
        expected = [s for s in stmts if not (strip and kind(s) == "sqlite_sequence")]
        digest = lambda xs: hashlib.sha256("\x00".join(sorted(xs)).encode()).hexdigest()
        if len(out) != len(expected) or digest(out) != digest(expected):
            print("::error::Reordering changed the statements; refusing to load", file=sys.stderr)
            return 1
    result = "\n".join(out) + "\n"

    print(f"Statements: {len(stmts)}; PRAGMA {len(groups['pragma'])}; CREATE TABLE {len(groups['table'])}; "
          f"rows and other {len(data)}; indexes, triggers and views {len(groups['post'])}")
    print(f"Foreign keys pointing at a later table in the export order: {rep['forward_refs']}")
    print(f"Tables with rows sorted parents first: {rep['tables_with_rows']}")
    print(f"Self-referencing foreign keys: {rep['self_tables']}; rows pointing at a later row: {rep['self_forward']}")
    cycles = "; ".join(" <-> ".join(c) for c in rep["cycles"]) or "none"
    print(f"Cycles between tables: {len(rep['cycles'])} ({cycles})")
    print(f"References left empty on insert and set after all rows: {rep['nulled']}")
    print(f"sqlite_sequence statements: {len(groups['sqlite_sequence'])}" + (" (set aside)" if strip else " (loaded after the rows)"))
    if strip:
        print(f"sqlite_sequence values saved for restore: {len(seq_pairs)}; not parsed: {seq_unparsed}")

    problem = offline_check(result)
    if problem:
        print(f"::error::Offline check failed (SQLite, foreign keys on, no deferral): {problem}. Not loading.", file=sys.stderr)
        return 1
    print("Offline check: loads into SQLite with foreign keys enforced and no deferral")

    with open(dst, "w", encoding="utf-8") as f:
        f.write(result)
    with open(seq_out, "w", encoding="utf-8") as f:
        for name, seq in seq_pairs:
            f.write(f"{name}\t{seq}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
