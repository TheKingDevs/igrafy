"""Generate the symbol-by-symbol aiograpi -> igrafy audit annex."""
from pathlib import Path
import ast
import re
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT.parent / 'aiograpi' / 'aiograpi'
TARGET = ROOT / 'docs' / 'auditoria-simbolos.md'

camel = lambda value: re.sub(r'_([a-z0-9])', lambda match: match.group(1).upper(), value)


def names_from_sources():
    names = {}
    for path in SOURCE.rglob('*.py'):
        try:
            tree = ast.parse(path.read_text(encoding='utf-8'))
        except (SyntaxError, UnicodeDecodeError):
            continue
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                if not node.name.startswith('_'):
                    names.setdefault(node.name, path.relative_to(SOURCE).as_posix())
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if (
                        isinstance(target, ast.Name)
                        and not target.id.startswith('_')
                        and target.id.isupper()
                    ):
                        names.setdefault(target.id, path.relative_to(SOURCE).as_posix())
    return names


def symbols_by_file():
    result = {}
    for path in SOURCE.rglob('*.py'):
        try:
            tree = ast.parse(path.read_text(encoding='utf-8'))
        except (SyntaxError, UnicodeDecodeError):
            continue
        names = set()
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                if not node.name.startswith('_'):
                    names.add(node.name)
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if (
                        isinstance(target, ast.Name)
                        and not target.id.startswith('_')
                        and target.id.isupper()
                    ):
                        names.add(target.id)
        if names:
            result[path.relative_to(SOURCE).as_posix()] = names
    return result


def scan_tree(revision=None):
    if revision is None:
        files = [(p, p.read_text(encoding='utf-8')) for p in (ROOT / 'src').rglob('*.ts')]
    else:
        listed = subprocess.check_output(
            ['git', 'ls-tree', '-r', '--name-only', revision, 'src'], cwd=ROOT, text=True
        ).splitlines()
        files = []
        for item in listed:
            if not item.endswith('.ts'):
                continue
            result = subprocess.run(
                ['git', 'show', f'{revision}:{item}'], cwd=ROOT, capture_output=True, text=True
            )
            if result.returncode == 0:
                files.append((Path(item), result.stdout))
    names = {}
    pattern = re.compile(
        r'export (?:declare )?(?:async )?(?:function|const|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)'
    )
    method = re.compile(r'^\s{4}(?:public\s+)?(?:async\s+)?(?:get\s+)?([A-Za-z_$][\w$]*)\s*[(:<]', re.M)
    for path, text in files:
        location = path.relative_to(ROOT).as_posix() if path.is_absolute() else path.as_posix()
        for found in pattern.findall(text) + method.findall(text):
            names.setdefault(found, location)
    return names


def target_for(source, name):
    structural = {
        'ChallengeChoice', 'NoteAudience', 'Session', 'CurlResponse', 'ZstdDecoder',
        'NativeLibraryAsset', 'InstagrapiJSONEncoder', 'TOTP', 'Client',
        'RealtimeClient', 'SocketMQTToTTransport'
    }
    if name.endswith('Mixin') or name in structural or 'Transport' in name or 'Session' in name:
        return 'src/compatibility/reference-mixins.ts'
    if source == 'exceptions.py':
        return 'src/domain/errors.ts'
    if source == 'config.py':
        return 'src/infrastructure/config/constants.ts'
    if name.isupper():
        return 'src/reference/reference-constants.ts'
    if source == 'types.py':
        return 'src/domain/types/reference-models.ts'
    if source == 'extractors.py':
        return 'src/reference/extractors.ts'
    if source.startswith('utils/'):
        return 'src/reference/utils.ts'
    if source == 'image_util.py':
        return 'src/reference/image.ts'
    if source == 'story.py':
        return 'src/reference/story.ts'
    if source == 'zones.py':
        return 'src/reference/zones.ts'
    if source == 'mixins/share.py':
        return 'src/reference/share.ts'
    if source in {'mixins/auth.py', 'mixins/bloks.py', 'mixins/base.py', 'mixins/challenge.py'}:
        return 'src/reference/settings.ts'
    if source in {'mixins/captcha.py', 'mixins/attestation.py'}:
        return 'src/reference/captcha.ts'
    if source in {'realtime/mqttot.py', 'realtime/fbns.py', 'transports.py', 'utls.py', 'utls_native.py', 'utls_build.py'}:
        return 'src/reference/protocol.ts'
    return 'src/compatibility/reference-client.ts'


def main():
    python_names = names_from_sources()
    current = scan_tree()
    previous = scan_tree('HEAD')
    rows = ['| REFERÊNCIA | IGRAFY (camelCase) | SITUAÇÃO | AÇÃO | ARQUIVO ALVO |',
            '|---|---|---|---|---|']
    counts = {'existia': 0, 'portado': 0, 'ausente': 0}
    for name in sorted(python_names):
        mapped = name if name.isupper() else camel(name)
        source = python_names[name]
        if mapped in current:
            if mapped in previous:
                situation, action = 'Presente', 'Nenhuma (já migrado)'
                counts['existia'] += 1
            else:
                situation, action = 'Portado', 'Implementado/alias adicionado'
                counts['portado'] += 1
            target = current[mapped]
        else:
            situation, action = 'AUSENTE', 'Implementar adapter'
            counts['ausente'] += 1
            target = target_for(source, name)
        rows.append(f'| `{name}` | `{mapped}` | {situation} | {action} | `{target}` |')
    module_rows = [
        '| REFERÊNCIA | NOME | SÍMBOLOS | DESTINO NO IGRAFY | COBERTURA | AÇÃO |',
        '|---|---|---:|---|---:|---|'
    ]
    for source, names in sorted(symbols_by_file().items()):
        targets = {}
        for name in sorted(names):
            mapped = name if name.isupper() else camel(name)
            if mapped in current:
                targets[current[mapped]] = targets.get(current[mapped], 0) + 1
        total = len(names)
        covered = sum(targets.values())
        target_text = ', '.join(
            f'`{path}` ({count})' for path, count in sorted(targets.items())
        ) or '—'
        adapter = any(
            key in path
            for key in ('compatibility', 'reference/protocol', 'transport-adapters')
            for path in targets
        )
        action = 'Adaptador/injeção documentada' if adapter else 'Sem pendência'
        module_rows.append(
            f'| `aiograpi/{source}` | `{source}` | {total} | {target_text} | '
            f'{covered * 100 // total}% | {action} |'
        )
    module_doc = [
        '# Anexo — inventário módulo a módulo',
        '',
        'Gerado por `scripts/generate-parity-audit.py`. Cada linha mostra um arquivo Python '
        'da referência, a quantidade de símbolos públicos e os arquivos TypeScript onde '
        'eles foram localizados (diretos, aliases ou adaptadores).',
        '',
        *module_rows,
        ''
    ]
    (ROOT / 'docs' / 'auditoria-modulos.md').write_text('\n'.join(module_doc), encoding='utf-8')

    text = [
        '# Anexo — inventário símbolo a símbolo',
        '',
        'Gerado por `scripts/generate-parity-audit.py` a partir da AST do pacote de referência.',
        'A coluna IGRAFY usa o nome camelCase exposto pelo pacote (direto ou pela fachada de compatibilidade).',
        '',
        f"Totais: {counts['existia']} já migrados, {counts['portado']} portados nesta auditoria, "
        f"{counts['ausente']} ausentes.",
        '',
        *rows,
        ''
    ]
    TARGET.write_text('\n'.join(text), encoding='utf-8')
    print(f'{TARGET}: {len(rows) - 2} symbols, {counts}')


if __name__ == '__main__':
    main()
