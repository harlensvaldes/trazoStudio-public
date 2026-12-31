"""Additive candidate registration and discoverable skills (not provider execution)."""
from hashlib import sha256
from pathlib import Path
import json
import re
import tomllib

import pytest

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / '.codex/config.toml'
MARKER = b'\n[agents.director-audiovisual]\n'


def verified_registration(data):
    assert data.count(MARKER) == 1
    baseline, addition = data.split(MARKER)
    # Hash of the independently published two-profile registry.
    assert sha256(baseline).hexdigest() == 'f786d12a4ae91cb1b47ae69b4455f9c3fd17563a4a70782815f999ec8b98494a'
    registry = tomllib.loads(data.decode('utf-8'))['agents']
    original = tomllib.loads(baseline.decode('utf-8'))['agents']
    assert set(registry) == set(original) | {'director-audiovisual'}
    assert all(registry[key] == value for key, value in original.items())
    assert registry['director-audiovisual']['config_file'] == 'agents/director-audiovisual.toml'
    return registry


def test_director_native_registration_preserves_historical_two_profiles():
    registry = verified_registration(CONFIG.read_bytes())
    director = ROOT / '.codex' / registry['director-audiovisual']['config_file']
    profile = tomllib.loads(director.read_text(encoding='utf-8'))
    core = (ROOT / 'agents/director-audiovisual/CORE.md').read_bytes()
    assert profile['name'] == 'director-audiovisual'
    assert profile['developer_instructions'].encode('utf-8') == core
    assert f'CORE SHA-256 {sha256(core).hexdigest()}' in director.read_text(encoding='utf-8').splitlines()[0]


@pytest.mark.parametrize('suffix', [
    b'\n[agents.unknown-role]\nconfig_file="unknown.toml"\n',
    MARKER + b'config_file="unknown.toml"\n',
])
def test_unknown_or_duplicate_registration_is_rejected(suffix):
    with pytest.raises((AssertionError, tomllib.TOMLDecodeError)):
        verified_registration(CONFIG.read_bytes() + suffix)


def test_live_contract_bindings_include_exact_new_installed_skill_texts():
    from studio.headless import contract_gate
    texts = {}
    entries = {item['id']:item for item in contract_gate.installed_references(texts)}
    assert len(entries) == 16
    for name in ('produccion-audiovisual', 'validacion-entregables'):
        entry = entries[name]
        expected = ROOT / f'.agents/skills/{name}/SKILL.md'
        text = expected.read_text(encoding='utf-8')
        assert entry['repository_path'] == expected.relative_to(ROOT).as_posix()
        assert entry['availability'] == 'installed' and entry['kind'] == 'skill'
        assert entry['version'] == '0.1.0'
        assert entry['sha256'] == sha256(text.encode('utf-8')).hexdigest()
        assert texts[name] == text
        assert entry['link'] == contract_gate.BOOTSTRAP + '/references/' + name
        assert re.search(r'^name: ' + re.escape(name) + '$', text, flags=re.MULTILINE)
    assert contract_gate._reference_path('agents/director-audiovisual/CORE.md') is None
    assert contract_gate._reference_path('../README.md') is None
