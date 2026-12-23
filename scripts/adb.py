"""Daily Hub data in the Claude artifact's database (Dec 2026). See docs/ARTIFACT.md.

The artifact page (artifact/fire.js) stores each logical Firestore doc, such as todos/main, as small docs at
<col>/<id>/f/<docId>: a top-level map field is one doc per key ("field~key"), any other field one doc ("field");
bodies are {"v": value}, or chunks {"c","i","n"} at "<docId>+<i>" for values over 180,000 characters.

Python can't call the artifact database itself; a Claude session moves the files:
  1. db_list(slug, "<col>/<id>/f", as_file=true)            -> list file
  2. DH_ADB_IN=<list file> DH_ADB_OUT=<dir> python3 scripts/<tool>.py ...   (tools that support it)
     or: python3 scripts/adb.py join <list file> > doc.json  /  adb.py plan <list file> <col/id> <new doc.json> <dir>
  3. db_write_files(slug, files from <dir>/writes.json "files")  and  db_write(slug, ops from "deletes"), if any
Every write carries ifVersion from the list file, so a page edit made in between makes the write fail safely:
read again and redo.
"""
import json, os, re, sys

CHUNK = 180000


def esc(s):
    out = []
    for ch in str(s):
        if re.match(r'[A-Za-z0-9_-]', ch):
            out.append(ch)
        else:
            c = ord(ch); out.append('.' + format(c, '02x') if c < 256 else '.u' + format(c, '04x'))
    return ''.join(out)


def unesc(s):
    return re.sub(r'\.u([0-9a-f]{4})|\.([0-9a-f]{2})', lambda m: chr(int(m.group(1) or m.group(2), 16)), s)


def _js(v):
    return json.dumps(v, separators=(',', ':'), ensure_ascii=False)


def to_docs(obj):
    out = {}

    def put(i, v):
        s = _js(v)
        if len(s) <= CHUNK:
            out[i] = {'v': v}; return
        n = -(-len(s) // CHUNK)
        for k in range(n):
            out[f'{i}+{k}'] = {'c': s[k * CHUNK:(k + 1) * CHUNK], 'i': k, 'n': n}
    for f, v in (obj or {}).items():
        if isinstance(v, dict) and v:
            for k, x in v.items():
                put(esc(f) + '~' + esc(k), x)
        else:
            put(esc(f), v)
    return out


def from_docs(docs):
    obj, parts = {}, {}

    def place(i, v):
        if '~' not in i:
            f = unesc(i)
            if isinstance(v, dict) and isinstance(obj.get(f), dict): obj[f].update(v)
            else: obj[f] = v
            return
        f, k = i.split('~', 1); f, k = unesc(f), unesc(k)
        if not isinstance(obj.get(f), dict): obj[f] = {}
        obj[f][k] = v
    for i, b in docs.items():
        p = i.rfind('+')
        if p > 0 and isinstance(b, dict) and 'c' in b:
            parts.setdefault(i[:p], []).append(b); continue
        place(i, (b or {}).get('v'))
    for base, ps in parts.items():
        ps.sort(key=lambda b: b['i'])
        if ps and len(ps) == ps[0]['n']:
            place(base, json.loads(''.join(b['c'] for b in ps)))
    return obj


def load_list(path):
    """A db_list(..., as_file=true) file -> ({docId: data}, {docId: version})."""
    docs, vers = {}, {}
    if not path or not os.path.exists(path):
        return docs, vers
    for line in open(path, encoding='utf-8'):
        line = line.strip()
        if not line or '{' not in line:
            continue
        o = json.loads(line[line.index('{'):])
        if 'id' in o:
            docs[o['id']] = o.get('data'); vers[o['id']] = o.get('version')
    return docs, vers


def plan(path, before_docs, versions, after_obj, outdir):
    """Write the changed docs of after_obj as files and return {"files": [...], "deletes": [...]}."""
    os.makedirs(outdir, exist_ok=True)
    want = to_docs(after_obj)
    files, deletes = [], []
    for i, body in want.items():
        if before_docs.get(i) == body:
            continue
        fn = os.path.abspath(os.path.join(outdir, (path.replace('/', '_') + '__' + i).replace('+', '_p') + '.json'))
        with open(fn, 'w', encoding='utf-8') as fh:
            json.dump(body, fh, ensure_ascii=False, separators=(',', ':'))
        e = {'op': 'set', 'path': f'{path}/f/{i}', 'file_path': fn}
        if versions.get(i): e['ifVersion'] = versions[i]
        files.append(e)
    for i in before_docs:
        if i not in want:
            deletes.append({'op': 'delete', 'path': f'{path}/f/{i}', 'ifVersion': versions.get(i)})
    out = {'files': files, 'deletes': deletes}
    with open(os.path.join(outdir, 'writes.json'), 'w') as fh:
        json.dump(out, fh, indent=1)
    return out


class FileDoc:
    """One logical doc read from a db_list file; save() plans the writes into DH_ADB_OUT."""
    def __init__(self, path, list_file=None, outdir=None):
        self.path = path
        self.list_file = list_file or os.environ.get('DH_ADB_IN')
        self.outdir = outdir or os.environ.get('DH_ADB_OUT') or 'adb-out'
        self.docs, self.vers = load_list(self.list_file)

    def read(self):
        return json.loads(json.dumps(from_docs(self.docs)))     # a copy: edits must not touch what was read

    def save(self, obj):
        return plan(self.path, self.docs, self.vers, obj, self.outdir)


def active():
    return bool(os.environ.get('DH_ADB_IN'))


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'join':                       # adb.py join <list file>
        print(json.dumps(from_docs(load_list(sys.argv[2])[0]), ensure_ascii=False))
    elif cmd == 'plan':                     # adb.py plan <list file> <col/id> <doc.json> <outdir>
        d, v = load_list(sys.argv[2])
        r = plan(sys.argv[3], d, v, json.load(open(sys.argv[4])), sys.argv[5])
        print(f"{len(r['files'])} docs to write, {len(r['deletes'])} to delete -> {sys.argv[5]}/writes.json")
    elif cmd == 'split':                    # adb.py split <doc.json> <col/id> <outdir>   (first copy, no versions)
        r = plan(sys.argv[3], {}, {}, json.load(open(sys.argv[2])), sys.argv[4])
        print(f"{len(r['files'])} docs -> {sys.argv[4]}/writes.json")
    else:
        print(__doc__)
