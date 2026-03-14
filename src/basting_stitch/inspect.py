from __future__ import annotations

import argparse
from pathlib import Path

from pyembroidery import EmbPattern, decode_embroidery_command, get_common_name_dictionary


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="inspect-pes",
        description="Inspect decoded stitches from an embroidery file.",
    )
    parser.add_argument("path", type=Path, help="Embroidery file to inspect")
    parser.add_argument(
        "--limit",
        type=int,
        default=20,
        help="Number of leading stitches to print before truncating output.",
    )
    parser.add_argument(
        "--tail",
        type=int,
        default=5,
        help="Number of trailing stitches to print when output is truncated.",
    )
    return parser


def format_pattern(pattern: EmbPattern, path: Path, limit: int = 20, tail: int = 5) -> str:
    names = get_common_name_dictionary()
    total = len(pattern.stitches)
    lines = [
        f"File: {path}",
        f"Stitches: {pattern.count_stitches()}",
        f"Threads: {pattern.count_threads()}",
        f"Bounds: {pattern.bounds()}",
    ]

    visible = min(max(limit, 0), total)
    for index, stitch in enumerate(pattern.stitches[:visible]):
        x, y, data = stitch
        command = decode_embroidery_command(data)[0]
        lines.append(f"{index:02d}: x={x:>4} y={y:>4} cmd={names[command]}")

    if visible < total:
        omitted = total - visible - min(max(tail, 0), total - visible)
        if omitted > 0:
            lines.append(f"... {omitted} stitches omitted ...")
        start = max(visible, total - max(tail, 0))
        for index, stitch in enumerate(pattern.stitches[start:], start=start):
            x, y, data = stitch
            command = decode_embroidery_command(data)[0]
            lines.append(f"{index:02d}: x={x:>4} y={y:>4} cmd={names[command]}")

    return "\n".join(lines)


def run(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.limit < 0 or args.tail < 0:
        parser.exit(2, "error: --limit and --tail must be zero or greater.\n")
    if not args.path.exists():
        parser.exit(2, f"error: File not found: {args.path}\n")

    pattern = EmbPattern()
    pattern.read(str(args.path))
    print(format_pattern(pattern, args.path, limit=args.limit, tail=args.tail))
    return 0


def main(argv: list[str] | None = None) -> int:
    return run(argv)


if __name__ == "__main__":
    raise SystemExit(main())
