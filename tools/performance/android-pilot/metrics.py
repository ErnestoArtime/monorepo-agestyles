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


def frames(text):
    total = _number(r"^\s*Total frames rendered:\s*(\d+)\s*$", text)
    janky = _number(r"^\s*Janky frames:\s*(\d+)\s*\(", text)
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
        "total_rendered": total,
        "janky_frames": janky,
        "profile_count": len(values),
        # Small samples are preserved, but do not support a robust p95.
        "profile_ms": values,
        "profile_p50_ms": statistics.median(values) if values else None,
        "profile_p95_ms": percentile(values, 0.95) if len(values) >= 20 else None,
    }
