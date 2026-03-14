import os
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def run_cli(*args: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    current_pythonpath = env.get("PYTHONPATH")
    src_path = str(ROOT / "src")
    env["PYTHONPATH"] = (
        src_path if not current_pythonpath else f"{src_path}{os.pathsep}{current_pythonpath}"
    )
    return subprocess.run(
        [sys.executable, "-m", "basting_stitch", *args],
        cwd=cwd,
        env=env,
        text=True,
        capture_output=True,
        check=False,
    )


def run_inspect(*args: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    current_pythonpath = env.get("PYTHONPATH")
    src_path = str(ROOT / "src")
    env["PYTHONPATH"] = (
        src_path if not current_pythonpath else f"{src_path}{os.pathsep}{current_pythonpath}"
    )
    return subprocess.run(
        [sys.executable, "-m", "basting_stitch.inspect", *args],
        cwd=cwd,
        env=env,
        text=True,
        capture_output=True,
        check=False,
    )


def test_cli_writes_requested_output_path(tmp_path: Path) -> None:
    result = run_cli("100mm", "80mm", "-o", "hoop_box", cwd=tmp_path)

    assert result.returncode == 0
    assert (tmp_path / "hoop_box.pes").exists()
    assert result.stdout.strip().endswith("hoop_box.pes")


def test_cli_auto_names_output_when_omitted(tmp_path: Path) -> None:
    result = run_cli("4in", "6cm", cwd=tmp_path)

    assert result.returncode == 0
    expected = tmp_path / "basting_4in_x_6cm.pes"
    assert expected.exists()
    assert result.stdout.strip().endswith(expected.name)


def test_cli_auto_names_requested_format_when_output_is_omitted(tmp_path: Path) -> None:
    result = run_cli("4in", "6cm", "--format", "dst", cwd=tmp_path)

    assert result.returncode == 0
    expected = tmp_path / "basting_4in_x_6cm.dst"
    assert expected.exists()
    assert result.stdout.strip().endswith(expected.name)


def test_cli_reports_invalid_input(tmp_path: Path) -> None:
    result = run_cli("12yd", "5cm", cwd=tmp_path)

    assert result.returncode != 0
    assert "Unsupported unit" in result.stderr


def test_cli_writes_default_named_file_when_output_is_existing_directory(tmp_path: Path) -> None:
    output_dir = tmp_path / "exports"
    output_dir.mkdir()

    result = run_cli("4in", "6cm", "-o", str(output_dir), cwd=tmp_path)

    assert result.returncode == 0
    expected = output_dir / "basting_4in_x_6cm.pes"
    assert expected.exists()
    assert result.stdout.strip().endswith(str(expected))


def test_cli_writes_requested_format(tmp_path: Path) -> None:
    result = run_cli("50mm", "30mm", "--format", "dst", "-o", "custom", cwd=tmp_path)

    assert result.returncode == 0
    assert (tmp_path / "custom.dst").exists()
    assert result.stdout.strip().endswith("custom.dst")


def test_cli_infers_format_from_output_extension(tmp_path: Path) -> None:
    result = run_cli("50mm", "30mm", "-o", "custom.vp3", cwd=tmp_path)

    assert result.returncode == 0
    assert (tmp_path / "custom.vp3").exists()
    assert result.stdout.strip().endswith("custom.vp3")


def test_cli_replaces_output_extension_when_format_is_explicit(tmp_path: Path) -> None:
    result = run_cli("50mm", "30mm", "--format", "dst", "-o", "custom.pes", cwd=tmp_path)

    assert result.returncode == 0
    assert (tmp_path / "custom.dst").exists()
    assert not (tmp_path / "custom.pes").exists()
    assert result.stdout.strip().endswith("custom.dst")


def test_cli_reports_unsupported_output_extension(tmp_path: Path) -> None:
    result = run_cli("50mm", "30mm", "-o", "custom.abc", cwd=tmp_path)

    assert result.returncode != 0
    assert "Unsupported output extension" in result.stderr


def test_cli_accepts_custom_stitch_length(tmp_path: Path) -> None:
    result = run_cli("50mm", "30mm", "--stitch-length", "3mm", "-o", "custom", cwd=tmp_path)

    assert result.returncode == 0
    assert (tmp_path / "custom.pes").exists()


def test_inspect_cli_prints_decoded_stitches(tmp_path: Path) -> None:
    pes_path = tmp_path / "sample.pes"
    create = run_cli("50mm", "30mm", "-o", str(pes_path), cwd=tmp_path)
    assert create.returncode == 0

    result = run_inspect(str(pes_path), "--limit", "4", "--tail", "2", cwd=tmp_path)

    assert result.returncode == 0
    assert f"File: {pes_path}" in result.stdout
    assert "Stitches: 34" in result.stdout
    assert "00: x=   0 y=   0 cmd=STITCH" in result.stdout
    assert "03: x= 150 y=   0 cmd=STITCH" in result.stdout
    assert "... 28 stitches omitted ..." in result.stdout
    assert "33: x=   0 y=   0 cmd=END" in result.stdout
