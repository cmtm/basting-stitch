from pathlib import Path

import pytest
from pyembroidery import EmbPattern, END, STITCH

from basting_stitch.core import (
    DEFAULT_OUTPUT_FORMAT,
    ParsedDimension,
    STITCH_LENGTH_UNITS,
    build_pattern,
    default_output_path,
    ensure_output_extension,
    ensure_pes_extension,
    export_pattern_bytes,
    export_pes_bytes,
    format_dimension_token,
    get_output_format,
    generate_rectangle_points,
    parse_dimension_input,
    parse_dimension,
    resolve_output_path,
    stitch_length_to_units,
    supported_output_formats,
    write_pattern_file,
    write_pes_file,
)


def test_parse_dimension_defaults_to_millimeters() -> None:
    assert parse_dimension("50") == pytest.approx(50.0)


def test_parse_dimension_supports_centimeters() -> None:
    assert parse_dimension("5cm") == pytest.approx(50.0)


def test_parse_dimension_supports_inches() -> None:
    assert parse_dimension("2in") == pytest.approx(50.8)


def test_parse_dimension_is_case_insensitive() -> None:
    assert parse_dimension("4IN") == pytest.approx(101.6)


def test_parse_dimension_input_preserves_input_unit_for_filenames() -> None:
    assert parse_dimension_input("4IN") == ParsedDimension(4.0, "in", 101.6)


@pytest.mark.parametrize("raw", ["abc", "12yd", "0", "-5mm"])
def test_parse_dimension_rejects_invalid_values(raw: str) -> None:
    with pytest.raises(ValueError):
        parse_dimension(raw)


def test_generate_rectangle_points_closes_and_hits_corners() -> None:
    points = generate_rectangle_points(50.0, 35.0)

    assert points[0] == (0, 0)
    assert points[-1] == (0, 0)
    assert (500, 0) in points
    assert (500, 350) in points
    assert (0, 350) in points


def test_generate_rectangle_points_keep_segments_within_target_length() -> None:
    points = generate_rectangle_points(76.0, 53.0)
    deltas = [
        max(abs(next_x - x), abs(next_y - y))
        for (x, y), (next_x, next_y) in zip(points, points[1:])
    ]

    assert max(deltas) <= STITCH_LENGTH_UNITS


def test_generate_rectangle_points_use_remainder_stitch_at_edge_start() -> None:
    points = generate_rectangle_points(53.0, 10.0)

    assert points[:4] == [
        (0, 0),
        (30, 0),
        (80, 0),
        (130, 0),
    ]
    assert (530, 0) in points


def test_generate_rectangle_points_supports_small_dimensions() -> None:
    assert generate_rectangle_points(1.0, 1.0) == [
        (0, 0),
        (10, 0),
        (10, 10),
        (0, 10),
        (0, 0),
    ]


def test_generate_rectangle_points_support_custom_stitch_length() -> None:
    points = generate_rectangle_points(20.0, 10.0, stitch_length_mm=2.0)

    assert points[:5] == [
        (0, 0),
        (20, 0),
        (40, 0),
        (60, 0),
        (80, 0),
    ]


@pytest.mark.parametrize("stitch_length_mm", [0.0, -1.0, 0.01])
def test_stitch_length_to_units_rejects_invalid_values(stitch_length_mm: float) -> None:
    with pytest.raises(ValueError):
        stitch_length_to_units(stitch_length_mm)


def test_ensure_pes_extension_replaces_other_suffixes() -> None:
    assert ensure_pes_extension(Path("box.dst")) == Path("box.pes")


def test_ensure_output_extension_adds_requested_format() -> None:
    assert ensure_output_extension(Path("box"), "dst") == Path("box.dst")


def test_ensure_output_extension_preserves_supported_output_suffix() -> None:
    assert ensure_output_extension(Path("box.vp3")) == Path("box.vp3")


def test_default_output_path_uses_normalized_millimeters(tmp_path: Path) -> None:
    assert default_output_path(101.6, 60.0, tmp_path) == tmp_path / "basting_101.6mm_x_60mm.pes"


def test_format_dimension_token_preserves_inches_for_filename() -> None:
    assert format_dimension_token(ParsedDimension(4.0, "in", 101.6)) == "4in"


def test_default_output_path_can_use_user_unit_labels(tmp_path: Path) -> None:
    assert default_output_path(
        101.6,
        60.0,
        tmp_path,
        width_label="4in",
        height_label="60mm",
    ) == tmp_path / "basting_4in_x_60mm.pes"


def test_default_output_path_can_use_requested_output_format(tmp_path: Path) -> None:
    assert default_output_path(101.6, 60.0, tmp_path, output_format="dst") == (
        tmp_path / "basting_101.6mm_x_60mm.dst"
    )


def test_resolve_output_path_uses_default_name_inside_existing_directory(tmp_path: Path) -> None:
    output_dir = tmp_path / "out"
    output_dir.mkdir()

    assert resolve_output_path(
        101.6,
        60.0,
        output_dir,
        width_label="4in",
        height_label="60mm",
    ) == output_dir / "basting_4in_x_60mm.pes"


def test_resolve_output_path_uses_requested_format_inside_existing_directory(tmp_path: Path) -> None:
    output_dir = tmp_path / "out"
    output_dir.mkdir()

    assert resolve_output_path(101.6, 60.0, output_dir, output_format="svgz") == (
        output_dir / "basting_101.6mm_x_60mm.svgz"
    )


def test_resolve_output_path_rejects_unknown_extension() -> None:
    with pytest.raises(ValueError, match="Unsupported output extension"):
        resolve_output_path(50.0, 30.0, Path("box.abc"))


def test_supported_output_formats_include_common_writers() -> None:
    formats = supported_output_formats()

    assert formats
    assert get_output_format(DEFAULT_OUTPUT_FORMAT) in formats
    assert get_output_format("dst") in formats
    assert get_output_format("svg").mimetype == "image/svg+xml"


def test_get_output_format_supports_alias_extensions() -> None:
    format_info = get_output_format(".svgz")

    assert format_info.extension == "svg"
    assert "svgz" in format_info.extensions
    assert format_info.mimetype == "image/svg+xml"
    assert format_info.category == "vector"


def test_build_pattern_contains_single_closed_stitch_path() -> None:
    pattern = build_pattern(10.0, 5.0)
    commands = [stitch[2] for stitch in pattern.stitches]

    assert commands.count(STITCH) == len(pattern.stitches) - 1
    assert commands[-1] == END
    assert pattern.bounds() == (0, 0, 100, 50)


def test_write_pes_file_round_trips_with_pyembroidery(tmp_path: Path) -> None:
    path = write_pes_file(50.8, 25.4, tmp_path / "sample")

    assert path == tmp_path / "sample.pes"
    assert path.exists()
    assert path.stat().st_size > 0

    pattern = EmbPattern()
    pattern.read(str(path))

    assert pattern.bounds() == (0, 0, 508, 254)
    assert pattern.count_threads() == 1


def test_write_pattern_file_round_trips_with_pyembroidery(tmp_path: Path) -> None:
    path = write_pattern_file(50.8, 25.4, tmp_path / "sample", output_format="jef")

    assert path == tmp_path / "sample.jef"
    assert path.exists()
    assert path.stat().st_size > 0

    pattern = EmbPattern()
    pattern.read(str(path))

    assert pattern.bounds() == (0, 0, 508, 254)
    assert pattern.count_threads() == 1


def test_export_pes_bytes_round_trips_with_pyembroidery(tmp_path: Path) -> None:
    pes_bytes = export_pes_bytes(50.0, 30.0, stitch_length_mm=3.0)
    path = tmp_path / "from_bytes.pes"
    path.write_bytes(pes_bytes)

    pattern = EmbPattern()
    pattern.read(str(path))

    assert path.stat().st_size > 0
    assert pattern.bounds() == (0, 0, 500, 300)
    assert pattern.count_threads() == 1


def test_export_pattern_bytes_supports_other_writers() -> None:
    svg_bytes = export_pattern_bytes(50.0, 30.0, stitch_length_mm=3.0, output_format="svg")

    assert len(svg_bytes) > 0
    assert b"<svg" in svg_bytes
