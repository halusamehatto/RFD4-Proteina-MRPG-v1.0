"""Pending CPU tests: fresh storage only; do not run during the parent hold."""
import copy
from pathlib import Path
from types import SimpleNamespace

import pytest

from rfd4_mrpg import application_storage_paths_v04 as p

RUN = 'run_'+'a'*32
ATTEMPT = 'attempt_'+'b'*32


def service(root):
    root = Path(root).resolve()
    def owned(value):
        target = Path(value).resolve()
        if not target.is_relative_to(root): raise ValueError('outside selected data')
        return target
    return SimpleNamespace(root=root, storage=root/'deep'/'application'/'store', _path=owned)


def plan():
    return {'schema_version': '0.4', 'run_id': 'saved-plan', 'scratch': 'old-scratch',
        'output': 'old-output', 'pathway': 'scientific-pathway.json',
        'scope': 'public-benchmark', 'required_evaluations': ['geometry'],
        'stages': [{'id': 'generation', 'kind': 'generate', 'config': 'unchanged.json'},
                   {'id': 'geometry', 'kind': 'evaluate-generation'}]}


def test_new_layout_changes_only_operational_run_id_and_storage_paths(tmp_path):
    s = service(tmp_path)
    original = plan()
    saved = copy.deepcopy(original)
    config, layout = p.config_for_new_run(s, RUN, original)
    assert original == saved
    assert {k: v for k, v in config.items() if k not in {'run_id', 'scratch', 'output'}} == {
        k: v for k, v in original.items() if k not in {'run_id', 'scratch', 'output'}}
    assert layout['run_id'] == RUN
    assert Path(layout['run_root']).name == RUN
    assert not Path(layout['control_directory']).is_relative_to(s.storage)
    assert Path(layout['output']).parent == Path(layout['scratch']).parent


def test_legacy_accepted_row_retains_its_existing_layout_and_cannot_opt_in(tmp_path):
    s = service(tmp_path)
    directory = s.storage/'runs'/RUN
    row = {'id': RUN, 'config': str(directory/'product.json'), 'policy': str(directory/'resource-policy.json')}
    expected = p.expected_accepted_config(s, row, plan())
    assert expected['scratch'] == str(directory/'scratch')
    assert expected['output'] == str(directory/'output')
    new_config, layout = p.config_for_new_run(s, RUN, plan())
    assert expected != new_config
    row['policy'] = layout['policy_path']
    with pytest.raises(p.StoragePathError, match='storage identity changed'):
        p.expected_accepted_config(s, row, plan())


def test_new_accepted_row_is_bound_by_db_file_locations(tmp_path):
    s = service(tmp_path)
    config, layout = p.config_for_new_run(s, RUN, plan())
    row = {'id': RUN, 'config': layout['config_path'], 'policy': layout['policy_path']}
    assert p.expected_accepted_config(s, row, plan()) == config


def test_legacy_verification_never_consults_a_new_namespace(tmp_path, monkeypatch):
    s = service(tmp_path)
    directory = s.storage/'runs'/RUN
    row = {'id': RUN, 'config': str(directory/'product.json'), 'policy': str(directory/'resource-policy.json')}
    def reject_new_namespace(*args):
        raise AssertionError('Legacy record must not depend on a new namespace')
    monkeypatch.setattr(p, 'new_run_layout', reject_new_namespace)
    assert p.expected_accepted_config(s, row, plan())['scratch'] == str(directory/'scratch')


def test_inventory_keeps_full_snapshot_hash_nonce_and_current_source_names(tmp_path):
    s = service(tmp_path)
    config, layout = p.config_for_new_run(s, RUN, plan())
    value = p.path_inventory(s, layout, config,
        source_names=['src/rfd4_mrpg/example.py', 'tools/prep_worker.py', 'docs/upstream-pins.json'],
        input_names=['input.cif'], state_ids=['s0'])
    names = [r['path'].replace('\\', '/') for r in value['paths']]
    assert any('/code-snapshots/'+'0'*64+'/src/rfd4_mrpg/example.py' in n for n in names)
    assert any('/artifacts/workspace/docs/upstream-pins.json' in n for n in names)
    assert not any('/code-snapshots/' in n and n.endswith('/docs/upstream-pins.json') for n in names)
    assert any('generation-sample-'+'0'*32+'-request.json' in n for n in names)
    assert any(n.endswith('/generation/state-models/s0.json.tmp') for n in names)
    assert str(Path(layout['owner_path'])).replace('\\', '/') in names
    assert any(n.endswith('/d/attempt_'+'0'*32+'/console.log') for n in names)
    assert any(n.endswith('/d/attempt_'+'0'*32+'/dispatch-result.json.tmp') for n in names)
    assert not value['actual_filesystem_probe_performed']
    assert not Path(layout['control_directory']).exists()


def test_deep_selected_data_rejected_before_any_probe_write(tmp_path):
    s = service(tmp_path/('deep-'+'x'*100))
    config, layout = p.config_for_new_run(s, RUN, plan())
    inventory = p.path_inventory(s, layout, config, source_names=['src/rfd4_mrpg/example.py'])
    with pytest.raises(p.StoragePathError) as caught:
        p.check_lengths(inventory)
    assert caught.value.code == 'RUN_STORAGE_PATH_TOO_DEEP'
    assert caught.value.details['probe_files_written'] == 0
    assert not s.root.exists()


def test_non_bmp_characters_count_as_two_windows_code_units():
    assert p.utf16_length('\U0001f9ec') == 2
    assert p.utf16_length('日本語') == 3


def probe_inventory(s, layout):
    names = [str(Path(layout['control_directory'])/'fixture.json'),
             str(Path(layout['control_directory'])/'fixture.json.tmp')]
    return {'layout': layout, 'paths': [{'path': n, 'utf16_units': p.utf16_length(n)} for n in names],
            'path_count': len(names)}


def test_explicit_small_owned_probe_reads_hashes_and_removes_only_its_files(tmp_path):
    s = service(tmp_path)
    layout = p.new_run_layout(s, RUN)
    result = p.probe_fresh_paths(s, probe_inventory(s, layout))
    assert result['status'] == 'PASS_FRESH_PATH_WRITE_READ_SHA_PREFLIGHT'
    assert result['path_count'] == 2
    assert len({r['sha256'] for r in result['checks']}) == 1
    assert result['new_run_destinations_fresh_after_cleanup']
    assert result['runtime_model_source_bytes_copied'] == 0
    assert not Path(layout['control_directory']).exists()


def test_existing_slot_and_data_are_preserved_and_collision_rejects(tmp_path, monkeypatch):
    s = service(tmp_path)
    monkeypatch.setattr(p, '_slot', lambda _: 'c'*12)
    layout = p.new_run_layout(s, RUN)
    p.claim_control_directory(s, layout)
    marker = Path(layout['owner_path']).read_bytes()
    with pytest.raises(p.StoragePathError) as caught:
        p.probe_fresh_paths(s, probe_inventory(s, layout))
    assert caught.value.code == 'RUN_STORAGE_ALREADY_EXISTS'
    other = 'run_'+'a'*12+'b'*20
    assert p.new_run_layout(s, other)['slot'] == layout['slot']
    with pytest.raises(p.StoragePathError):
        p.claim_control_directory(s, p.new_run_layout(s, other))
    assert Path(layout['owner_path']).read_bytes() == marker


def test_new_run_identifier_uses_twelve_random_bytes_and_seventeen_safe_characters(monkeypatch):
    calls = []
    def random(n):
        calls.append(n)
        return 'A'*15+'_'
    monkeypatch.setattr(p.secrets, 'token_urlsafe', random)
    assert p.new_run_id() == 'r'+'A'*15+'_'
    assert calls == [12]


def test_new_short_identity_preserves_full_identity_and_current_source_path_width():
    root = Path(__file__).resolve().parents[1]
    s = service(root)
    run_id = 'r'+'A'*15+'_'
    config, layout = p.config_for_new_run(s, run_id, plan())
    inventory = p.path_inventory(s, layout, config)
    result = p.check_lengths(inventory)
    assert result['maximum_utf16_units'] <= p.MAX_FILE_UTF16
    assert Path(layout['run_root']).name == run_id
    assert len(layout['slot']) == 12


def test_legacy_dispatch_directory_never_consults_new_namespace(tmp_path, monkeypatch):
    s = service(tmp_path)
    directory = s.storage/'runs'/RUN
    row = {'id': RUN, 'config': str(directory/'product.json'), 'policy': str(directory/'resource-policy.json')}
    def reject_new_namespace(*args):
        raise AssertionError('Legacy dispatch must not consult a new namespace')
    monkeypatch.setattr(p, 'new_run_layout', reject_new_namespace)
    assert p.accepted_dispatch_directory(s, row, ATTEMPT) == directory/ATTEMPT


def test_new_dispatch_uses_short_directory_and_retains_existing_early_receipt(tmp_path):
    s = service(tmp_path)
    layout = p.new_run_layout(s, RUN)
    row = {'id': RUN, 'config': layout['config_path'], 'policy': layout['policy_path']}
    short = Path(layout['control_directory'])/'d'/ATTEMPT
    assert p.accepted_dispatch_directory(s, row, ATTEMPT) == short
    assert not short.exists()
    old = s.storage/'runs'/RUN/ATTEMPT
    old.mkdir(parents=True)
    receipt = old/'dispatch-result.json'
    receipt.write_bytes(b'owned old receipt: preserve')
    assert p.accepted_dispatch_directory(s, row, ATTEMPT) == old
    assert receipt.read_bytes() == b'owned old receipt: preserve'
    short.mkdir(parents=True)
    with pytest.raises(p.StoragePathError) as caught:
        p.accepted_dispatch_directory(s, row, ATTEMPT)
    assert caught.value.code == 'AMBIGUOUS_DISPATCH_STORAGE'
    assert receipt.read_bytes() == b'owned old receipt: preserve'


def test_dispatch_rejects_mixed_db_bindings_and_invalid_attempt_identity(tmp_path):
    s = service(tmp_path)
    layout = p.new_run_layout(s, RUN)
    row = {'id': RUN, 'config': layout['config_path'],
           'policy': str(s.storage/'runs'/RUN/'resource-policy.json')}
    with pytest.raises(p.StoragePathError) as caught:
        p.accepted_dispatch_directory(s, row, ATTEMPT)
    assert caught.value.code == 'RUN_STORAGE_BINDING_CHANGED'
    with pytest.raises(p.StoragePathError) as caught:
        p.accepted_dispatch_directory(s, row, '../attempt_bad')
    assert caught.value.code == 'INVALID_ATTEMPT_STORAGE_ID'


def test_existing_short_dispatch_directory_is_reused_read_only(tmp_path):
    s = service(tmp_path)
    layout = p.new_run_layout(s, RUN)
    row = {'id': RUN, 'config': layout['config_path'], 'policy': layout['policy_path']}
    short = Path(layout['control_directory'])/'d'/ATTEMPT
    short.mkdir(parents=True)
    assert p.accepted_dispatch_directory(s, row, ATTEMPT) == short


@pytest.mark.parametrize('source', ('../escape.py', 'C:/escape.py', '/absolute.py', 'a\\b.py'))
def test_invalid_relative_names_do_not_create_paths(tmp_path, source):
    s = service(tmp_path)
    config, layout = p.config_for_new_run(s, RUN, plan())
    with pytest.raises(p.StoragePathError):
        p.path_inventory(s, layout, config, source_names=[source])
    assert not Path(layout['control_directory']).exists()
