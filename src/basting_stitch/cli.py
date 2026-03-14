from __future__ import annotations

import argparse
from pathlib import Path

from .core import (
    default_output_path,
    format_dimension_token,
    get_output_format,
    parse_dimension_input,
    write_pattern_file,
)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="basting-stitch",
        description="Create a rectangular basting stitch in any pyembroidery-supported output format.",
    )
    parser.add_argument("width", help="Rectangle width, e.g. 50, 5cm, or 2in")
    parser.add_argument("height", help="Rectangle height, e.g. 75, 7.5cm, or 3in")
    parser.add_argument(
        "--stitch-length",
        default="5mm",
        help="Target stitch length, e.g. 5mm, 0.5cm, or 0.2in",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        help="Output file path. If omitted, an auto-generated filename is used in the current directory.",
    )
    parser.add_argument(
        "-f",
        "--format",
        help="Output format or extension, e.g. pes, dst, jef, vp3, svg, or png. Defaults to PES unless inferred from --output.",
    )
    return parser


def run(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        width = parse_dimension_input(args.width)
        height = parse_dimension_input(args.height)
        stitch_length = parse_dimension_input(args.stitch_length)
        output_format = args.format
        if output_format is not None:
            get_output_format(output_format)
        output_path = args.output or default_output_path(
            width.millimeters,
            height.millimeters,
            width_label=format_dimension_token(width),
            height_label=format_dimension_token(height),
            output_format=output_format or "pes",
        )
        final_path = write_pattern_file(
            width.millimeters,
            height.millimeters,
            output_path,
            stitch_length_mm=stitch_length.millimeters,
            width_label=format_dimension_token(width),
            height_label=format_dimension_token(height),
            output_format=output_format,
        )
    except ValueError as exc:
        parser.exit(2, f"error: {exc}\n")

    print(final_path)
    return 0


def main(argv: list[str] | None = None) -> int:
    return run(argv)
