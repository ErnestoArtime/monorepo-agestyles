"""Pure parsers for AG330. Preserve units and avoid raw device logs."""
import math
import re
import statistics
from csv import DictReader
from io import StringIO


def _number(pattern, text):
    values = re.findall(pattern, text, flags=re.MULTILINE)
    if len(values) != 1:
        raise ValueError("missing or ambiguous numeric field")
    return int(values[0])


def startup(text):
    if len(re.findall(r"^\s*Status:\s*ok\s*$", text, flags=re.MULTILINE)) != 1:
        raise ValueError("start did not report OK")
    total = _number(r"^\s*TotalTime:\s*(\d+)\s*$", text)
    wait = _number(r"^\s*WaitTime:\s*(\d+)\s*$", text)
    state = re.findall(r"^\s*LaunchState:\s*(COLD|WARM|HOT)\s*$", text, flags=re.MULTILINE)
    if len(state) > 1:
        raise ValueError("ambiguous launch state")
    return {
        "total_time_ms": total,
        "wait_time_ms": wait,
        "launch_state": state[0] if state else None,
    }


def total_pss_kib(text):
    # Android 36 explicit process rollup, not the per-category table's TOTAL row.
    return _number(r"^\s*TOTAL PSS:\s*(\d+)(?:\s|$)", text)


def percentile(samples, p):
    if not samples:
        raise ValueError("no samples")
    values = sorted(samples)
    return values[max(0, math.ceil(p * len(values)) - 1)]


def frame_shape(text):
    """Sanitized structural diagnostics; never return window titles, IDs or raw output."""
    separators = list(re.finditer(r"^\s*Profile data in ms:\s*$", text, flags=re.MULTILINE))
    prefix = text[:separators[0].start()] if separators else text
    tables = text.split("---PROFILEDATA---")[1::2]
    required = {"Flags", "IntendedVsync", "FrameCompleted"}
    return {
        "process_headers": len(re.findall(r"Graphics info for pid \d+ ", text)),
        "profile_sections": len(separators),
        "total_fields_all": len(re.findall(r"^\s*Total frames rendered:", text, flags=re.MULTILINE)),
        "total_fields_process": len(re.findall(r"^\s*Total frames rendered:", prefix, flags=re.MULTILINE)),
        "janky_fields_all": len(re.findall(r"^\s*Janky frames:", text, flags=re.MULTILINE)),
        "janky_fields_process": len(re.findall(r"^\s*Janky frames:", prefix, flags=re.MULTILINE)),
        "profile_markers": text.count("---PROFILEDATA---"),
        "profile_tables": [
            {"rows": max(0, len(table.strip().splitlines()) - 1),
             "required_columns": required <= set(table.strip().splitlines()[0].split(",")) if table.strip() else False}
            for table in tables
        ],
    }


def frames(text):
    # Android 16 dumps global renderer data before WindowManagerGlobal's
    # "Profile data in ms:" marker; each window emits another summary and CSV.
    # Do not sum the overlapping process and window counts.
    shape = frame_shape(text)
    if shape["process_headers"] > 1 or shape["profile_sections"] > 1:
        raise ValueError("multiple process or profile sections")
    if shape["profile_markers"] % 2:
        raise ValueError("unterminated frame profile")
    prefix = re.split(r"^\s*Profile data in ms:\s*$", text, maxsplit=1, flags=re.MULTILINE)[0]
    total = _number(r"^\s*Total frames rendered:\s*(\d+)\s*$", prefix)
    janky = _number(r"^\s*Janky frames:\s*(\d+)\s*\(", prefix)
    if janky > total:
        raise ValueError("invalid frame counters")
    values = []
    # Each window's PROFILEDATA is a separate table.
    segments = text.split("---PROFILEDATA---")
    for i in range(1, len(segments), 2):
        block = segments[i].strip()
        if not block:
            continue
        reader = DictReader(StringIO(block))
        if not {"Flags", "IntendedVsync", "FrameCompleted"} <= set(reader.fieldnames or []):
            raise ValueError("unsupported profile frame columns")
        for row in reader:
            try:
                flags, start, end = (int(row[k]) for k in ("Flags", "IntendedVsync", "FrameCompleted"))
            except (ValueError, TypeError):
                raise ValueError("invalid frame timestamp") from None
            if flags != 0 or start <= 0 or end <= start or end == (1 << 63) - 1:
                continue
            values.append((end - start) / 1_000_000)
    return {
        "summary_scope": "process-global",
        "profile_scope": "window tables",
        "total_rendered": total,
        "janky_frames": janky,
        "profile_count": len(values),
        # Small samples are preserved, but do not support a robust p95.
        "profile_ms": values,
        "profile_p50_ms": statistics.median(values) if values else None,
        "profile_p95_ms": percentile(values, 0.95) if len(values) >= 20 else None,
    }
