from __future__ import annotations

from functools import lru_cache
from io import BytesIO
import re
from dataclasses import dataclass
from pathlib import Path

import pyembroidery
from pyembroidery import EmbPattern

TENTHS_OF_MM_PER_MM = 10
STITCH_LENGTH_MM = 5.0
STITCH_LENGTH_UNITS = int(STITCH_LENGTH_MM * TENTHS_OF_MM_PER_MM)
DEFAULT_OUTPUT_FORMAT = "pes"

_DIMENSION_RE = re.compile(
    r"^\s*(?P<value>[+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?P<unit>[a-zA-Z]*)\s*$"
)
_UNIT_FACTORS = {
    "": 1.0,
    "mm": 1.0,
    "cm": 10.0,
    "in": 25.4,
}


@dataclass(frozen=True)
class ParsedDimension:
    value: float
    unit: str
    millimeters: float


@dataclass(frozen=True)
class OutputFormat:
    extension: str
    extensions: tuple[str, ...]
    description: str
    mimetype: str | None
    category: str | None


def _normalize_unit(unit: str) -> str:
    return unit or "mm"


def _normalize_extension(extension: str) -> str:
    normalized = extension.strip().lower()
    if normalized.startswith("."):
        normalized = normalized[1:]
    if not normalized:
        raise ValueError("Output format cannot be empty.")
    return normalized


@lru_cache(maxsize=1)
def _load_output_format_registry() -> tuple[
    tuple[OutputFormat, ...],
    dict[str, OutputFormat],
    dict[str, object],
]:
    formats: list[OutputFormat] = []
    alias_map: dict[str, OutputFormat] = {}
    writer_map: dict[str, object] = {}

    for raw_format in pyembroidery.supported_formats():
        writer = raw_format.get("writer")
        if writer is None:
            continue

        extensions = tuple(
            dict.fromkeys(
                _normalize_extension(extension)
                for extension in raw_format.get("extensions", (raw_format["extension"],))
            )
        )
        format_info = OutputFormat(
            extension=_normalize_extension(raw_format["extension"]),
            extensions=extensions,
            description=str(raw_format.get("description", "")).strip(),
            mimetype=raw_format.get("mimetype"),
            category=raw_format.get("category"),
        )
        formats.append(format_info)
        writer_map[format_info.extension] = writer
        for extension in extensions:
            alias_map[extension] = format_info

    return tuple(formats), alias_map, writer_map


def supported_output_formats() -> tuple[OutputFormat, ...]:
    return _load_output_format_registry()[0]


def _supported_format_names() -> str:
    return ", ".join(format_info.extension for format_info in supported_output_formats())


def get_output_format(extension: str | None = None) -> OutputFormat:
    token = DEFAULT_OUTPUT_FORMAT if extension is None else _normalize_extension(extension)
    format_info = _load_output_format_registry()[1].get(token)
    if format_info is None:
        raise ValueError(
            f"Unsupported output format {extension!r}. Supported formats are: {_supported_format_names()}."
        )
    return format_info


def _resolved_output_extension(
    output_path: Path | None = None,
    *,
    output_format: str | None = None,
) -> str:
    if output_format is not None:
        requested = _normalize_extension(output_format)
        get_output_format(requested)
        return requested
    if output_path is not None and output_path.suffix:
        suffix = _normalize_extension(output_path.suffix)
        try:
            get_output_format(suffix)
        except ValueError as exc:
            raise ValueError(
                f"Unsupported output extension {output_path.suffix!r}. "
                f"Supported formats are: {_supported_format_names()}."
            ) from exc
        return suffix
    return DEFAULT_OUTPUT_FORMAT


def ensure_output_extension(path: Path, output_format: str | None = None) -> Path:
    extension = _resolved_output_extension(path, output_format=output_format)
    if path.suffix:
        if output_format is None:
            return path
        suffix = _normalize_extension(path.suffix)
        if suffix == extension:
            return path
        return path.with_suffix(f".{extension}")
    return path.with_name(f"{path.name}.{extension}")


def parse_dimension_input(raw: str) -> ParsedDimension:
    """Parse a width/height argument into rich dimension data."""
    match = _DIMENSION_RE.match(raw)
    if not match:
        raise ValueError(f"Invalid dimension {raw!r}. Use values like 50, 5cm, or 2in.")

    value = float(match.group("value"))
    unit = match.group("unit").lower()

    if unit not in _UNIT_FACTORS:
        raise ValueError(
            f"Unsupported unit in {raw!r}. Supported units are mm, cm, and in."
        )
    if value <= 0:
        raise ValueError(f"Dimension {raw!r} must be greater than zero.")

    return ParsedDimension(
        value=value,
        unit=_normalize_unit(unit),
        millimeters=value * _UNIT_FACTORS[unit],
    )


def parse_dimension(raw: str) -> float:
    """Parse a width/height argument into millimeters."""
    return parse_dimension_input(raw).millimeters


def mm_to_units(value_mm: float) -> int:
    return int(round(value_mm * TENTHS_OF_MM_PER_MM))


def stitch_length_to_units(stitch_length_mm: float) -> int:
    if stitch_length_mm <= 0:
        raise ValueError("Stitch length must be greater than zero.")

    stitch_length_units = mm_to_units(stitch_length_mm)
    if stitch_length_units <= 0:
        raise ValueError("Stitch length must be at least 0.1mm.")
    return stitch_length_units


def format_mm(value_mm: float) -> str:
    return f"{value_mm:.3f}".rstrip("0").rstrip(".")


def format_dimension_token(dimension: ParsedDimension) -> str:
    return f"{format_mm(dimension.value)}{dimension.unit}"


def ensure_pes_extension(path: Path) -> Path:
    return ensure_output_extension(path, DEFAULT_OUTPUT_FORMAT)


def default_output_path(
    width_mm: float,
    height_mm: float,
    directory: Path | None = None,
    *,
    width_label: str | None = None,
    height_label: str | None = None,
    output_format: str = DEFAULT_OUTPUT_FORMAT,
) -> Path:
    width_part = width_label or f"{format_mm(width_mm)}mm"
    height_part = height_label or f"{format_mm(height_mm)}mm"
    extension = _resolved_output_extension(output_format=output_format)
    base = f"basting_{width_part}_x_{height_part}.{extension}"
    target_dir = directory if directory is not None else Path.cwd()
    return target_dir / base


def resolve_output_path(
    width_mm: float,
    height_mm: float,
    output_path: Path,
    *,
    width_label: str | None = None,
    height_label: str | None = None,
    output_format: str | None = None,
) -> Path:
    if output_path.exists() and output_path.is_dir():
        return default_output_path(
            width_mm,
            height_mm,
            output_path,
            width_label=width_label,
            height_label=height_label,
            output_format=output_format or DEFAULT_OUTPUT_FORMAT,
        )
    return ensure_output_extension(output_path, output_format)


def _interpolate_edge(
    start: tuple[int, int],
    end: tuple[int, int],
    stitch_length_units: int,
) -> list[tuple[int, int]]:
    start_x, start_y = start
    end_x, end_y = end
    distance = abs(end_x - start_x) + abs(end_y - start_y)
    if distance == 0:
        return []

    step_x = 0 if start_x == end_x else (1 if end_x > start_x else -1)
    step_y = 0 if start_y == end_y else (1 if end_y > start_y else -1)
    remainder = distance % stitch_length_units
    first_step = remainder or stitch_length_units
    traveled = first_step
    points: list[tuple[int, int]] = []
    while traveled <= distance:
        x = start_x + (step_x * traveled)
        y = start_y + (step_y * traveled)
        point = (x, y)
        if not points or point != points[-1]:
            points.append(point)
        traveled += stitch_length_units
    return points


def generate_rectangle_points(
    width_mm: float,
    height_mm: float,
    *,
    stitch_length_mm: float = STITCH_LENGTH_MM,
) -> list[tuple[int, int]]:
    stitch_length_units = stitch_length_to_units(stitch_length_mm)
    width_units = mm_to_units(width_mm)
    height_units = mm_to_units(height_mm)
    corners = [
        (0, 0),
        (width_units, 0),
        (width_units, height_units),
        (0, height_units),
        (0, 0),
    ]

    points = [corners[0]]
    for start, end in zip(corners, corners[1:]):
        points.extend(_interpolate_edge(start, end, stitch_length_units))
    return points


def build_pattern(
    width_mm: float,
    height_mm: float,
    *,
    stitch_length_mm: float = STITCH_LENGTH_MM,
) -> EmbPattern:
    points = generate_rectangle_points(
        width_mm,
        height_mm,
        stitch_length_mm=stitch_length_mm,
    )
    pattern = EmbPattern()
    pattern.add_thread("#000000")

    for index, (x, y) in enumerate(points):
        if index == 0:
            pattern.stitch_abs(x, y)
        else:
            pattern.stitch_abs(x, y)
    pattern.end()
    return pattern


def export_pattern_bytes(
    width_mm: float,
    height_mm: float,
    *,
    stitch_length_mm: float = STITCH_LENGTH_MM,
    output_format: str = DEFAULT_OUTPUT_FORMAT,
) -> bytes:
    pattern = build_pattern(
        width_mm,
        height_mm,
        stitch_length_mm=stitch_length_mm,
    )
    format_info = get_output_format(output_format)
    writer = _load_output_format_registry()[2][format_info.extension]
    stream = BytesIO()
    EmbPattern.write_embroidery(writer, pattern, stream)
    return stream.getvalue()


def export_pes_bytes(
    width_mm: float,
    height_mm: float,
    *,
    stitch_length_mm: float = STITCH_LENGTH_MM,
) -> bytes:
    return export_pattern_bytes(
        width_mm,
        height_mm,
        stitch_length_mm=stitch_length_mm,
        output_format=DEFAULT_OUTPUT_FORMAT,
    )


def write_pattern_file(
    width_mm: float,
    height_mm: float,
    output_path: Path,
    *,
    stitch_length_mm: float = STITCH_LENGTH_MM,
    width_label: str | None = None,
    height_label: str | None = None,
    output_format: str | None = None,
) -> Path:
    pattern = build_pattern(
        width_mm,
        height_mm,
        stitch_length_mm=stitch_length_mm,
    )
    final_path = resolve_output_path(
        width_mm,
        height_mm,
        output_path,
        width_label=width_label,
        height_label=height_label,
        output_format=output_format,
    )
    final_path.parent.mkdir(parents=True, exist_ok=True)
    pattern.write(str(final_path))
    return final_path


def write_pes_file(
    width_mm: float,
    height_mm: float,
    output_path: Path,
    *,
    stitch_length_mm: float = STITCH_LENGTH_MM,
    width_label: str | None = None,
    height_label: str | None = None,
) -> Path:
    return write_pattern_file(
        width_mm,
        height_mm,
        output_path,
        stitch_length_mm=stitch_length_mm,
        width_label=width_label,
        height_label=height_label,
        output_format=DEFAULT_OUTPUT_FORMAT,
    )
