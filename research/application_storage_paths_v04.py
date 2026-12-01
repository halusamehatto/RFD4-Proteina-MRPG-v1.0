"""New-GUI-run storage layout and model-free path admission.

No existing run/plan is migrated. Hash/UUID spellings and scientific configs
are preserved. Probing is an explicit separate call and never runs on import.
"""
from __future__ import annotations

import copy
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets

SCHEMA = '0.4.desktop-short-run-storage.1'
MAX_FILE_UTF16 = 259
MAX_DIRECTORY_UTF16 = 247
MAX_PATHS = 8192
_HASH = '0'*64
_NONCE = '0'*32
PARENT_PREFLIGHT_SHA256 = 'c405fdbe2773f14724e6de6714ae1016f906c67b3b26b59e38ec9cbfae553299'


class StoragePathError(RuntimeError):
    def __init__(self, code, message, details=None):
        super().__init__(message)
        self.code, self.details = code, details or {}


def utf16_length(value):
    return len(str(value).encode('utf-16-le'))//2


def _encoded(value):
    return json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def new_run_id():
    """New GUI metadata only: 12 random bytes, 96 bits, 17 URL-safe characters."""
    value = 'r'+secrets.token_urlsafe(12)
    if not re.fullmatch('r[A-Za-z0-9_-]{16}', value):
        raise StoragePathError('INVALID_RUN_STORAGE_ID', 'Bounded random GUI run identity unavailable')
    return value


def _slot(run_id):
    return hashlib.sha256(run_id.encode('ascii')).hexdigest()[:12]


def new_run_layout(service, run_id):
    """Pure allocation: the unchanged full run ID is still used by product.Run.

    A 12-hex directory slot is only a storage name. Its owner marker binds the
    full run ID; a slot collision rejects instead of overwriting or changing ID.
    """
    if not isinstance(run_id, str) or not re.fullmatch('(?:run_[0-9a-f]{32}|r[A-Za-z0-9_-]{16})', run_id):
        raise StoragePathError('INVALID_RUN_STORAGE_ID', 'Complete accepted legacy or current run identity required')
    root = Path(service.root).resolve()
    namespace = service._path(root/'.ui')
    slot = _slot(run_id)
    control = service._path(namespace/slot)
    scratch, output = service._path(control/'s'), service._path(control/'o')
    return {'schema_version': SCHEMA, 'run_id': run_id, 'slot': slot,
        'namespace': str(namespace), 'control_directory': str(control),
        'config_path': str(control/'p.json'), 'policy_path': str(control/'r.json'),
        'receipt_path': str(control/'path-check.json'), 'owner_path': str(control/'owner.json'),
        'scratch': str(scratch), 'output': str(output), 'run_root': str(scratch/run_id)}


def config_for_new_run(service, run_id, saved_plan_config):
    layout = new_run_layout(service, run_id)
    config = copy.deepcopy(saved_plan_config)
    config.update(run_id=run_id, scratch=layout['scratch'], output=layout['output'])
    return config, layout


def claim_control_directory(service, layout):
    """Exclusively reserve the fresh metadata slot after a successful probe.

    The full UUID owner marker resolves shortened directory-slot collisions.
    An orphan after a failed CAS is retained; it is never silently recycled.
    """
    if layout != new_run_layout(service, layout.get('run_id')):
        raise StoragePathError('INVALID_STORAGE_LAYOUT', 'Exact internal layout required')
    namespace, control = Path(layout['namespace']), Path(layout['control_directory'])
    namespace.mkdir(parents=True, exist_ok=True)
    try: control.mkdir()
    except FileExistsError as exc:
        raise StoragePathError('RUN_STORAGE_ALREADY_EXISTS', '既存の保存先は変更しません。新しい実行を作成してください。') from exc
    with Path(layout['owner_path']).open('xb') as stream:
        stream.write(_encoded({'schema_version': SCHEMA, 'run_id': layout['run_id'], 'slot': layout['slot']}))
        stream.flush(); os.fsync(stream.fileno())
    return control


def expected_accepted_config(service, run, saved_plan_config):
    """Choose by the DB-bound control-file path, not by mutable JSON contents.

    Old accepted rows retain the exact legacy location and old scratch/output.
    A changed old config cannot opt itself into the new layout.
    """
    config, policy = service._path(run['config']), service._path(run['policy'])
    legacy = service._path(service.storage/'runs'/run['id'])
    if config == legacy/'product.json' and policy == legacy/'resource-policy.json':
        expected = copy.deepcopy(saved_plan_config)
        expected.update(run_id=run['id'], scratch=str(legacy/'scratch'), output=str(legacy/'output'))
        return expected
    # Legacy verification above never consults or creates the new namespace.
    layout = new_run_layout(service, run['id'])
    if config == Path(layout['config_path']) and policy == Path(layout['policy_path']):
        expected, _ = config_for_new_run(service, run['id'], saved_plan_config)
        return expected
    raise StoragePathError('RUN_STORAGE_BINDING_CHANGED', 'Accepted run storage identity changed')


def accepted_dispatch_directory(service, run, attempt_id):
    """Resolve an attempt's logs without moving any existing receipt.

    Legacy DB-bound configurations keep the legacy directory. Early short-run
    configurations also keep an already-existing legacy attempt directory.
    Two existing candidates are ambiguous and reject; no files are changed.
    """
    if not isinstance(attempt_id, str) or not re.fullmatch('attempt_[0-9a-f]{32}', attempt_id):
        raise StoragePathError('INVALID_ATTEMPT_STORAGE_ID', 'Complete accepted attempt identity required')
    config, policy = service._path(run['config']), service._path(run['policy'])
    legacy_control = service._path(service.storage/'runs'/run['id'])
    legacy = service._path(legacy_control/attempt_id)
    if config == legacy_control/'product.json' and policy == legacy_control/'resource-policy.json':
        if legacy.exists() and not legacy.is_dir():
            raise StoragePathError('DISPATCH_STORAGE_NOT_DIRECTORY', 'Accepted dispatcher storage is not a directory')
        return legacy
    layout = new_run_layout(service, run['id'])
    if config != Path(layout['config_path']) or policy != Path(layout['policy_path']):
        raise StoragePathError('RUN_STORAGE_BINDING_CHANGED', 'Accepted run storage identity changed')
    short = service._path(Path(layout['control_directory'])/'d'/attempt_id)
    old_exists, short_exists = legacy.exists(), short.exists()
    if old_exists and short_exists:
        raise StoragePathError('AMBIGUOUS_DISPATCH_STORAGE',
            '同じ実行の記録が2つの保存先にあります。既存記録を保持し、確認できるまで開始しません。')
    selected = legacy if old_exists else short
    if selected.exists() and not selected.is_dir():
        raise StoragePathError('DISPATCH_STORAGE_NOT_DIRECTORY', 'Accepted dispatcher storage is not a directory')
    return selected


def source_relative_names(package_directory=None, *, separated_data_root=False):
    """Same source-name closure as product.frozen_workspace, with no byte copies."""
    directory = Path(package_directory or Path(__file__).resolve().parent)
    files = sorted(directory.glob('*.py'))
    if not files or len(files) > 512: raise StoragePathError('SOURCE_NAME_BOUND', 'Finite package source closure required')
    if any(p.is_symlink() or p.is_junction() for p in files):
        raise StoragePathError('LINKED_STORAGE_SOURCE', 'Linked package source is unsupported')
    names = ['src/rfd4_mrpg/'+p.name for p in files]
    names += ['tools/prep_worker.py', 'pyproject.toml', 'docs/upstream-pins.json',
              'docs/weight-inventory.json', 'docs/prep-windows-patch.json']
    if separated_data_root:
        names += ['.installation/runtime-bindings.json', '.installation/data-templates.json']
    return names


def path_inventory(service, layout, product, *, source_names=None, input_names=(), state_ids=()):
    """Predict current fresh-run paths from actual source/stage/input names.

    Full 64-hex snapshot keys and 32-hex phase nonces stay full width. Runtime
    third-party cache-generated names and later technical-repair variants are
    not claimed to be exhaustively predictable by this fresh-run inventory.
    """
    if layout != new_run_layout(service, layout.get('run_id')):
        raise StoragePathError('INVALID_STORAGE_LAYOUT', 'Exact internally allocated layout required')
    if product.get('run_id') != layout['run_id'] or product.get('scratch') != layout['scratch'] or product.get('output') != layout['output']:
        raise StoragePathError('INVALID_STORAGE_LAYOUT', 'Configuration must use its exact new-run storage layout')
    if source_names is None:
        from .workspace import SEPARATED_DATA_ROOT
        source_names = source_relative_names(separated_data_root=SEPARATED_DATA_ROOT)
    root, output = Path(layout['run_root']), Path(layout['output'])
    paths = {}
    def add(path, origin):
        path = service._path(path)
        paths.setdefault(str(path), set()).add(origin)
    def relative(value):
        if not isinstance(value, str): raise StoragePathError('INVALID_STORAGE_NAME', 'Relative path names required')
        p = PurePosixPath(value)
        if not p.parts or p.is_absolute() or '..' in p.parts or '\\' in value or ':' in value:
            raise StoragePathError('INVALID_STORAGE_NAME', 'Source/output name escapes its root')
        return Path(*p.parts)
    for name in ('config_path', 'policy_path', 'receipt_path', 'owner_path'):
        add(layout[name], 'application control metadata')
    dispatcher = Path(layout['control_directory'])/'d'/('attempt_'+_NONCE)
    for name in ('console.log', 'dispatch-result.json'):
        add(dispatcher/name, 'application dispatcher full32 attempt identity')
    for name in ('OWNER.json', 'worker-source.json', 'worker.json'):
        add(root/name, 'storage.Run / product worker owner')
    for name in ('temp', 'huggingface', 'torch', 'numba', 'atomworks', 'xdg', 'triton', 'matplotlib'):
        add(root/'worker-cache'/name/'path-check.dat', 'product.cache_environment fixed directory accessibility')
    for name in ('product.json', 'owner.json', 'lifecycle.json', 'cleanup.json', 'MANIFEST.json', 'config.json', 'STOP'):
        add(output/name, 'product lifecycle/export')
    sources = list(source_names)
    if not 1 <= len(sources) <= 520: raise StoragePathError('SOURCE_NAME_BOUND', 'Finite source-name closure required')
    for name in sources:
        name = relative(name)
        add(root/'workspace'/name, 'product.frozen_workspace')
        add(output/'artifacts'/'workspace'/name, 'product.export_product frozen workspace copy')
        # runner.config_identity copies package modules + the two fixed helpers.
        if str(name).replace('\\', '/').startswith('src/') or name.as_posix() in {'tools/prep_worker.py', 'pyproject.toml'}:
            add(root/'code-snapshots'/_HASH/name, 'runner.config_identity full64 snapshot')
            add(output/'artifacts'/'code-snapshots'/_HASH/name, 'product.export_product code snapshot copy')
    for index, name in enumerate(input_names):
        name = relative(name).name
        add(output/'inputs'/(str(index)+'-'+name), 'product.export_product input basename')
    stages = product.get('stages', [])
    if not isinstance(stages, list) or not 1 <= len(stages) <= 64:
        raise StoragePathError('STAGE_NAME_BOUND', 'Finite product stages required')
    for stage in stages:
        sid = stage.get('id')
        if not isinstance(sid, str) or not re.fullmatch('[A-Za-z0-9_-]+', sid):
            raise StoragePathError('INVALID_STORAGE_NAME', 'Existing product stage IDs required')
        artifacts = ['stage-result.json', 'stdout-isolated.log', 'stderr-isolated.log', 'network-guard.json']
        add(root/(sid+'-request.json'), 'product.execute_stage request')
        add(root/'worker-history'/(sid+'-9999999999.json'), 'product archive_worker conservative history width')
        if stage.get('kind') == 'generate':
            artifacts += ['manifest.json', 'design.cif', 'design.fasta', 'structure-qa.json', 'output.pt',
                'prepared.pt', 'checkpoint.pt', 'initial_noise.pt', 'progress.json', 'guidance.json',
                'sampling-stage-result.json', 'serialization-network-guard.json', 'preparation.log',
                'console.log', 'serialization.log', 'candidate-map.json', 'evaluation.json', 'pathway.json']
            for phase in ('prepare', 'sample', 'serialize'):
                add(root/(sid+'-'+phase+'-'+_NONCE+'-request.json'), 'product.execute_stage full32 phase nonce')
            for name in ('prepared-artifact.json', 'base-features.pt', 'stage-result.json', 'sources.json'):
                artifacts.append('cpu-prepared-'+_NONCE+'/'+name)
            for state in state_ids:
                artifacts.append('state-models/'+str(relative(state))+'.json')
        if stage.get('kind') == 'archive':
            artifacts += ['archive/objects/'+_HASH+'/evaluation.json',
                          'archive/objects/'+_HASH+'/candidate.json']
        for name in artifacts:
            add(root/sid/relative(name), 'current stage artifact/request handoff')
            add(output/'artifacts'/sid/relative(name), 'product.export_product stage artifact copy')
    # io.write_json writes a same-directory .tmp before atomic replacement.
    for name, origins in list(paths.items()):
        if name.endswith('.json'):
            add(Path(name).with_suffix('.json.tmp'), 'io.write_json atomic temporary')
    if len(paths) > MAX_PATHS: raise StoragePathError('PATH_INVENTORY_BOUND', 'Path inventory exceeds finite preflight bound')
    rows = [{'path': name, 'utf16_units': utf16_length(name), 'origins': sorted(origins)}
            for name, origins in sorted(paths.items())]
    return {'schema_version': SCHEMA, 'layout': layout, 'paths': rows, 'path_count': len(rows),
        'coverage': 'CURRENT_FRESH_PRODUCT_SOURCE_REQUEST_PRIMARY_ARTIFACT_AND_EXPORT_NAMES',
        'not_covered': ['Third-party dynamic cache/compiler names', 'Later technical-repair source variants',
                        'Unregistered external predictor-specific nested output names'],
        'parent_actual_preflight_reference_sha256': PARENT_PREFLIGHT_SHA256,
        'actual_filesystem_probe_performed': False, 'scientific_execution': False}


def check_lengths(inventory):
    failures = []
    rows = inventory.get('paths')
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_PATHS or inventory.get('path_count') != len(rows):
        raise StoragePathError('PATH_INVENTORY_BOUND', 'Finite exact path inventory required')
    for row in rows:
        p = Path(row['path'])
        units = utf16_length(p)
        if units > MAX_FILE_UTF16:
            failures.append({'path': str(p), 'reason': 'WINDOWS_LEGACY_FILE_PATH', 'utf16_units': units})
        elif any(utf16_length(part) > 255 for part in p.parts):
            failures.append({'path': str(p), 'reason': 'FILESYSTEM_COMPONENT_LENGTH'})
        else:
            too_long = next((parent for parent in p.parents if utf16_length(parent) > MAX_DIRECTORY_UTF16), None)
            if too_long is not None: failures.append({'path': str(too_long), 'reason': 'WINDOWS_LEGACY_DIRECTORY_PATH'})
    if failures:
        raise StoragePathError('RUN_STORAGE_PATH_TOO_DEEP',
            '保存先の階層が深すぎるため、計算を開始できません。アプリのデータ保存先に、より短い場所を選んでください。OS設定の変更は不要です。',
            {'failures': failures[:16], 'failure_count': len(failures), 'probe_files_written': 0})
    return {'status': 'PLANNED_PATH_LENGTHS_FIT', 'path_count': inventory['path_count'],
            'maximum_utf16_units': max(utf16_length(row['path']) for row in inventory['paths']),
            'actual_filesystem_probe_performed': False}


def probe_fresh_paths(service, inventory):
    """Explicit admission probe; never call under a resource hold.

    Small fixed bytes only. No source/runtime/model data is copied. Probe only
    absent new-run destinations; created files and newly-created empty dirs are
    removed without recursive deletion or touching an existing run/quota DB.
    """
    check_lengths(inventory)  # Reject impossible names before the first write.
    layout = inventory['layout']
    if layout != new_run_layout(service, layout.get('run_id')):
        raise StoragePathError('INVALID_STORAGE_LAYOUT', 'Exact internal layout required')
    control = Path(layout['control_directory'])
    payload = b'RFD4-MRPG fresh path admission; no scientific output.\n'
    digest = hashlib.sha256(payload).hexdigest()
    created_files, created_dirs, checks, cleanup_errors = [], [], [], []
    def parents(path):
        missing = []
        parent = path.parent
        while not parent.exists():
            service._path(parent); missing.append(parent); parent = parent.parent
        for directory in reversed(missing):
            directory.mkdir(); created_dirs.append(directory)
    try:
        # The caller must not probe accepted/initialized storage or old results.
        if control.exists():
            raise StoragePathError('RUN_STORAGE_ALREADY_EXISTS', '既存の保存先は変更しません。新しい実行を作成してください。')
        for row in inventory['paths']:
            path = service._path(row['path'])
            if not path.is_relative_to(control) or path == control:
                raise StoragePathError('INVALID_STORAGE_LAYOUT', 'Probe must stay inside the new run slot')
            parents(path)
            with path.open('xb') as stream: stream.write(payload); stream.flush(); os.fsync(stream.fileno())
            created_files.append(path)
            if path.read_bytes() != payload: raise OSError('Storage probe readback differs')
            checks.append({'path': str(path), 'utf16_units': row['utf16_units'], 'bytes': len(payload), 'sha256': digest})
    except StoragePathError:
        raise
    except (OSError, ValueError) as exc:
        raise StoragePathError('RUN_STORAGE_NOT_WRITABLE',
            '選択した保存先で計算用ファイルを保存・読み出しできません。書き込み可能な短いアプリデータ保存先を選んでください。',
            {'observed_error': type(exc).__name__, 'successful_probe_paths': len(checks)}) from exc
    finally:
        for path in reversed(created_files):
            try:
                if path.read_bytes() == payload: path.unlink()
                else: cleanup_errors.append(str(path))
            except OSError: cleanup_errors.append(str(path))
        for directory in reversed(created_dirs):
            try: directory.rmdir()
            except OSError:
                # Another fresh run may have used the shared namespace parent;
                # its independent slot is never removed or treated as our run.
                if directory != Path(layout['namespace']): cleanup_errors.append(str(directory))
    if cleanup_errors:
        raise StoragePathError('RUN_STORAGE_PROBE_CLEANUP_UNCONFIRMED',
            '保存先の事前確認用ファイルの終了を確認できません。計算は開始していません。',
            {'retained_paths': cleanup_errors[:16]})
    return {'status': 'PASS_FRESH_PATH_WRITE_READ_SHA_PREFLIGHT', 'schema_version': SCHEMA,
        'path_count': len(checks), 'checks': checks, 'maximum_utf16_units': max(r['utf16_units'] for r in checks),
        'actual_filesystem_probe_performed': True, 'scientific_execution': False,
        'runtime_model_source_bytes_copied': 0, 'new_run_destinations_fresh_after_cleanup': True}
