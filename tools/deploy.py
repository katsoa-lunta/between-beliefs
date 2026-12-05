#!/usr/bin/env python3
"""Deploy Between Beliefs to GitHub Pages without printing credentials."""
import base64
import json
import os
from pathlib import Path
import sys
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
TOKEN_FILE = Path('/Coze/Drive/game/.deploy/token.txt')
OWNER = 'katsoa-lunta'
REPO = 'between-beliefs'
FULL = f'{OWNER}/{REPO}'
API = 'https://api.github.com'
PAGES_URL = f'https://{OWNER}.github.io/{REPO}/'
BRANCH = 'main'
TOKEN = TOKEN_FILE.read_text(encoding='utf-8').strip()
if not TOKEN:
    raise SystemExit('Token file is empty.')


def request(method, url, payload=None, accepted=(200, 201), timeout=90):
    data = None if payload is None else json.dumps(payload).encode('utf-8')
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header('Authorization', f'token {TOKEN}')
    req.add_header('Accept', 'application/vnd.github+json')
    req.add_header('User-Agent', 'between-beliefs-deploy')
    req.add_header('X-GitHub-Api-Version', '2022-11-28')
    if data is not None:
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read()
            body = json.loads(raw.decode('utf-8')) if raw else {}
            return res.status, body
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        try:
            body = json.loads(raw.decode('utf-8')) if raw else {}
        except Exception:
            body = {'message': 'Non-JSON API error'}
        if exc.code in accepted:
            return exc.code, body
        message = body.get('message', '')
        raise RuntimeError(f'{method} {url} -> HTTP {exc.code}: {message}') from None


def collect_files():
    files = [ROOT / 'index.html', ROOT / 'README.md']
    for folder in ('css', 'js'):
        files.extend(p for p in (ROOT / folder).rglob('*') if p.is_file())
    for folder in ('bg', 'cg', 'bgm'):
        files.extend(p for p in (ROOT / 'assets' / folder).rglob('*') if p.is_file())
    files.extend(p for p in (ROOT / 'assets' / 'chars' / 'cut').rglob('*') if p.is_file())
    files.extend(p for p in (ROOT / 'tools').rglob('*') if p.is_file() and '__pycache__' not in p.parts)
    unique = sorted(set(files), key=lambda p: p.relative_to(ROOT).as_posix())
    for file in unique:
        if not file.is_file():
            raise RuntimeError(f'Missing deploy file: {file}')
        if file.stat().st_size > 95 * 1024 * 1024:
            raise RuntimeError(f'File too large for GitHub blob API: {file.name}')
    return unique


def ensure_repository():
    try:
        status, repo = request('POST', f'{API}/user/repos', {
            'name': REPO, 'private': False, 'description': '置信之间 · Between Beliefs — 原创悬疑视觉小说',
            'has_issues': True, 'has_projects': False, 'has_wiki': False,
            'auto_init': False, 'homepage': PAGES_URL
        }, accepted=(201,))
        print(f'Repository created: {repo["html_url"]}', flush=True)
        return repo
    except RuntimeError as exc:
        if 'HTTP 422' not in str(exc):
            raise
        _, repo = request('GET', f'{API}/repos/{FULL}')
        if repo.get('owner', {}).get('login', '').lower() != OWNER.lower():
            raise RuntimeError('Existing repository owner mismatch.')
        print(f'Repository reused: {repo["html_url"]}', flush=True)
        return repo


def ensure_nojekyll():
    path = '.nojekyll'
    url = f'{API}/repos/{FULL}/contents/{path}'
    sha = None
    try:
        _, old = request('GET', url, accepted=(200,))
        sha = old.get('sha')
    except RuntimeError as exc:
        if 'HTTP 404' not in str(exc):
            raise
    payload = {'message': 'Initialize GitHub Pages', 'content': '', 'branch': BRANCH}
    if sha:
        payload['sha'] = sha
    request('PUT', url, payload, accepted=(200, 201))
    print('Bootstrap .nojekyll: OK', flush=True)


def current_head():
    try:
        _, ref = request('GET', f'{API}/repos/{FULL}/git/ref/heads/{BRANCH}')
        return ref['object']['sha']
    except RuntimeError as exc:
        if 'HTTP 404' in str(exc):
            return None
        raise


def deploy_tree(files, parent):
    entries = []
    payload_files = files + [None]
    for index, file in enumerate(payload_files, 1):
        rel = '.nojekyll' if file is None else file.relative_to(ROOT).as_posix()
        raw = b'' if file is None else file.read_bytes()
        _, blob = request('POST', f'{API}/repos/{FULL}/git/blobs', {
            'content': base64.b64encode(raw).decode('ascii'), 'encoding': 'base64'
        }, accepted=(201,), timeout=180)
        entries.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': blob['sha']})
        print(f'Blob {index}/{len(payload_files)}: {rel} ({len(raw)} bytes)', flush=True)
    _, tree = request('POST', f'{API}/repos/{FULL}/git/trees', {'tree': entries}, accepted=(201,), timeout=180)
    commit_payload = {'message': 'Deploy Between Beliefs visual novel', 'tree': tree['sha']}
    if parent:
        commit_payload['parents'] = [parent]
    _, commit = request('POST', f'{API}/repos/{FULL}/git/commits', commit_payload, accepted=(201,))
    if current_head():
        request('PATCH', f'{API}/repos/{FULL}/git/refs/heads/{BRANCH}', {
            'sha': commit['sha'], 'force': False
        })
    else:
        request('POST', f'{API}/repos/{FULL}/git/refs', {
            'ref': f'refs/heads/{BRANCH}', 'sha': commit['sha']
        }, accepted=(201,))
    print(f'Commit deployed: {commit["sha"]}', flush=True)
    return commit['sha']


def enable_pages():
    try:
        request('POST', f'{API}/repos/{FULL}/pages', {
            'source': {'branch': BRANCH, 'path': '/'}
        }, accepted=(201,))
        print('GitHub Pages enabled.', flush=True)
    except RuntimeError as exc:
        if 'HTTP 409' not in str(exc) and 'HTTP 422' not in str(exc):
            raise
        print('GitHub Pages already configured.', flush=True)


def wait_for_build():
    last = None
    for _ in range(110):
        try:
            _, build = request('GET', f'{API}/repos/{FULL}/pages/builds/latest', accepted=(200,))
            status = build.get('status', 'unknown')
            if status != last:
                print(f'Pages build: {status}', flush=True)
                last = status
            if status == 'built':
                return True
            if status in ('failed', 'error'):
                detail = build.get('error', {}).get('message', 'unknown build error')
                raise RuntimeError(f'Pages build failed: {detail}')
        except RuntimeError as exc:
            if 'HTTP 404' not in str(exc):
                raise
        time.sleep(5)
    print('Pages build did not report built within the polling window.', flush=True)
    return False


def verify_online():
    targets = ['', 'js/story.js', 'js/engine.js', 'assets/bg/bus.png',
               'assets/chars/cut/shenzheng_soft.png', 'assets/bgm/truth.mp3', 'assets/cg/ending.png']
    results = {}
    for target in targets:
        url = PAGES_URL + target
        req = urllib.request.Request(url, headers={'User-Agent': 'between-beliefs-verify', 'Cache-Control': 'no-cache'})
        try:
            with urllib.request.urlopen(req, timeout=45) as res:
                body = res.read()
                results[target or '/'] = res.status
                print(f'Online HTTP {res.status}: {url} ({len(body)} bytes)', flush=True)
                if target == '' and '置信之间'.encode('utf-8') not in body:
                    raise RuntimeError('Online homepage does not contain the expected title.')
        except Exception as exc:
            results[target or '/'] = str(exc)
            print(f'Online verification pending: {url}: {exc}', flush=True)
    return all(v == 200 for v in results.values())


def main():
    files = collect_files()
    print(f'Deploy files: {len(files)}', flush=True)
    ensure_repository()
    ensure_nojekyll()
    parent = current_head()
    deploy_tree(files, parent)
    enable_pages()
    built = wait_for_build()
    online = verify_online()
    print(f'Repository: https://github.com/{FULL}', flush=True)
    print(f'Pages: {PAGES_URL}', flush=True)
    if not built or not online:
        print('Deployment completed with verification caveats; see messages above.', flush=True)
        sys.exit(2)
    print('DEPLOY AND ONLINE VERIFICATION: PASS', flush=True)


if __name__ == '__main__':
    main()
