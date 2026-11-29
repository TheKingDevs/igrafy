"""Generate TypeScript exports for public constants found in the reference tree.

Only literal values, simple references, unions, regular expressions and f-strings
are converted. The output is committed so consumers never need the reference
sources. Names already exported by the handwritten parity layer are skipped.
"""
from pathlib import Path
import ast
import json

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT.parent / 'aiograpi' / 'aiograpi'
TARGET = ROOT / 'src' / 'reference' / 'reference-constants.ts'

SKIP = {
    'MEDIA_TYPES_GQL',
    'METADATA_FFMPEG_MESSAGE',
    'MOVIEPY_2_FFMPEG_MESSAGE',
    'MOVIEPY_2_INSTALL_MESSAGE',
    'STORY_BUILDER_PILLOW_MESSAGE',
    'STORY_BUILDER_VIDEO_EXTRA_MESSAGE',
    'THUMBNAIL_FFMPEG_MESSAGE',
    'XDT_MEDIA_TYPES_GQL',
}


def quote(value):
    return json.dumps(value, ensure_ascii=False)


class Converter:
    def __init__(self, names):
        self.names = names

    def value(self, node):
        if isinstance(node, ast.Constant):
            if node.value is None:
                return 'null'
            if isinstance(node.value, str):
                return quote(node.value)
            if isinstance(node.value, bool):
                return 'true' if node.value else 'false'
            return str(node.value)
        if isinstance(node, ast.Name):
            return node.id if node.id in self.names else quote(node.id)
        if isinstance(node, ast.Attribute):
            return f'{self.value(node.value)}.{node.attr}'
        if isinstance(node, (ast.List, ast.Tuple, ast.Set)):
            return '[' + ', '.join(self.value(item) for item in node.elts) + ']'
        if isinstance(node, ast.Dict):
            entries = []
            for key, item in zip(node.keys, node.values):
                name = self.value(key) if key is not None else 'null'
                entries.append(f'{name}: {self.value(item)}')
            return '{' + ', '.join(entries) + '}'
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            return f'-{self.value(node.operand)}'
        if isinstance(node, ast.BinOp):
            operator = ' + ' if isinstance(node.op, ast.Add) else ' | '
            return f'{self.value(node.left)}{operator}{self.value(node.right)}'
        if isinstance(node, ast.JoinedStr):
            parts = []
            for item in node.values:
                if isinstance(item, ast.Constant) and isinstance(item.value, str):
                    parts.append(item.value.replace('`', '\\`'))
                elif isinstance(item, ast.FormattedValue):
                    parts.append('${' + self.value(item.value) + '}')
            return '`' + ''.join(parts) + '`'
        if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name):
            if node.value.id == 'Literal':
                return self.union(node.slice)
        if isinstance(node, ast.Call):
            name = node.func.id if isinstance(node.func, ast.Name) else None
            if name == 're' or (
                isinstance(node.func, ast.Attribute) and node.func.attr == 'compile'
            ):
                if node.args:
                    return f'new RegExp({self.value(node.args[0])})'
            if name == 'Literal' and node.args:
                return self.union(node.args[0])
            if name == 'logging' or (
                isinstance(node.func, ast.Attribute) and node.func.attr == 'getLogger'
            ):
                if node.args:
                    return '{ name: ' + self.value(node.args[0]) + ' }'
        return 'null'

    def union(self, node):
        values = node.elts if isinstance(node, (ast.List, ast.Tuple)) else [node]
        return ' | '.join(self.value(item) for item in values)


def collect():
    found = {}
    for path in sorted(SOURCE.rglob('*.py')):
        try:
            tree = ast.parse(path.read_text(encoding='utf-8'))
        except (SyntaxError, UnicodeDecodeError):
            continue
        def collect_nodes(nodes):
            for node in nodes:
                if not isinstance(node, ast.Assign):
                    continue
                for target in node.targets:
                    if (
                        isinstance(target, ast.Name)
                        and not target.id.startswith('_')
                        and target.id.isupper()
                        and target.id not in SKIP
                    ):
                        found.setdefault(
                            target.id, (path.relative_to(SOURCE).as_posix(), node.value)
                        )

        collect_nodes(tree.body)
        collect_nodes(ast.walk(tree))
    return found


def ordered(found):
    """Emit dependencies before the constants that reference them."""
    result = []
    state = {}

    def visit(name):
        if state.get(name) == 'done':
            return
        if state.get(name) == 'active':
            return
        state[name] = 'active'
        for child in ast.walk(found[name][1]):
            if isinstance(child, ast.Name) and child.id in found and child.id != name:
                visit(child.id)
        state[name] = 'done'
        result.append(name)

    for name in sorted(found):
        visit(name)
    return result


def main():
    found = collect()
    converter = Converter(set(found))
    order = ordered(found)
    lines = [
        '/** Generated by scripts/generate-reference-constants.py. Do not edit manually. */',
        '/**',
        ' * Public constants from the reference modules. A few message constants are',
        ' * exported by the handwritten parity modules instead and are intentionally',
        ' * skipped here to avoid duplicate root exports.',
        ' */',
        '',
    ]
    for name in order:
        source, node = found[name]
        lines.append(f'/** Source: {source}. */')
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'TypeVar':
            lines.append(f'export type {name} = unknown')
        else:
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'Literal':
                lines.append(f'export type {name} = {converter.union(node.args[0])}')
                lines.append(f'export const {name} = [{converter.union(node.args[0])}] as const')
            elif (
                isinstance(node, ast.Subscript)
                and isinstance(node.value, ast.Name)
                and node.value.id == 'Literal'
            ):
                lines.append(f'export type {name} = {converter.value(node.slice)}')
                lines.append(f'export const {name} = [{converter.value(node.slice)}] as const')
            else:
                lines.append(f'export const {name} = {converter.value(node)}')
        lines.append('')
    TARGET.write_text('\n'.join(lines), encoding='utf-8')
    print(f'{TARGET}: {len(found)} constants')


if __name__ == '__main__':
    main()
