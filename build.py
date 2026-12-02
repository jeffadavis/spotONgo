#!/usr/bin/env python3
"""Build spotONgo release files into dist/ and write version.json.

    python3 build.py

Bump APP_VERSION in src/app.html before building a release.
"""
import base64, json, os, re, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC, DIST = os.path.join(ROOT, 'src'), os.path.join(ROOT, 'dist')
REPO = 'jeffadavis/spotONgo'
UPDATE_URL = os.environ.get('SPOTONGO_UPDATE_URL') or f'https://raw.githubusercontent.com/{REPO}/main/version.json'

def read(*p): return open(os.path.join(SRC, *p), encoding='utf-8').read()
def write(name, text): open(os.path.join(DIST, name), 'w', encoding='utf-8', newline='\n').write(text)

app = read('app.html')
version = re.search(r"const APP_VERSION = '([\d.]+)'", app).group(1)
os.makedirs(DIST, exist_ok=True)

# 1. the app itself (what the launcher downloads)
write('app.html', app)

# 2. launcher: carries a built-in copy of the app and checks for newer versions
launcher = (read('launcher.html')
    .replace('__APP_B64__', base64.b64encode(app.encode('utf-8')).decode())
    .replace('__APP_VERSION__', version).replace('__UPDATE_URL__', UPDATE_URL))
write('spotONgo.html', launcher)

# 3. Eos helper with the operator screen built in
bridge = (read('eos-bridge.src.js')
    .replace('__OPERATOR_B64__', base64.b64encode(read('operator.html').encode('utf-8')).decode())
    .replace('__BRIDGE_VERSION__', version).replace('__UPDATE_URL__', UPDATE_URL))
write('eos-bridge.js', bridge)

# 4. download package
with zipfile.ZipFile(os.path.join(DIST, 'spotONgo.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
    def add(arc, data, mode=0o644):
        zi = zipfile.ZipInfo('spotONgo/' + arc); zi.compress_type = zipfile.ZIP_DEFLATED
        zi.create_system = 3; zi.external_attr = (0o100000 | mode) << 16; z.writestr(zi, data)
    add('spotONgo.html', launcher); add('eos-bridge.js', bridge)
    for n in sorted(os.listdir(os.path.join(SRC, 'start'))):
        add(n, open(os.path.join(SRC, 'start', n), 'rb').read(), 0o755 if n.endswith('.command') else 0o644)

# 5. what installs check
json.dump({'version': version, 'app': 'dist/app.html', 'launcher': 'dist/spotONgo.html',
           'bridge': 'dist/eos-bridge.js', 'download': 'dist/spotONgo.zip'},
          open(os.path.join(ROOT, 'version.json'), 'w'), indent=2)
print('built spotONgo', version)
