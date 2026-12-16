"""Assemble the standalone app (index.html) from src/shell.html, src/engine.js and src/app.js."""
from pathlib import Path
root = Path(__file__).parent
shell = (root / 'src' / 'shell.html').read_text(encoding='utf-8')
engine = (root / 'src' / 'engine.js').read_text(encoding='utf-8')
app = (root / 'src' / 'app.js').read_text(encoding='utf-8')
html = shell.replace('<!--ENGINE-->', '<script>\n' + engine + '\n</script>').replace('<!--APP-->', '<script>\n' + app + '\n</script>')
(root / 'index.html').write_text(html, encoding='utf-8')
print(f'index.html written ({len(html):,} bytes)')
