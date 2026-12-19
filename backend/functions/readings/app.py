"""Lambda handler for public family-link and reading ingestion routes."""

from __future__ import annotations

import base64
import json
import os
from typing import Any

from boto3.dynamodb.conditions import Key

from common import (
    error_response,
    from_ddb,
    get_s3,
    get_table,
    iso_from_ms,
    json_response,
    now_ms,
    parse_body,
    to_ddb,
)

MAX_WAVEFORM_POINTS = int(os.environ.get("MAX_WAVEFORM_POINTS", "600"))


def _handle_link(body: dict[str, Any]) -> dict[str, Any]:
    """Link a familyId to an ASHA worker via her 6-character code."""
    code = str(body.get("code") or "").strip().upper()
    family_id = str(body.get("familyId") or "").strip()
    consent = body.get("consent") is True

    if not consent:
        return error_response(400, "consent_required", "Parent consent is required before linking.")
    if not code or not family_id:
        return error_response(400, "invalid_request", "code and familyId are required.")

    table = get_table()
    resp = table.query(
        IndexName="GSI1",
        KeyConditionExpression=Key("GSI1PK").eq(f"CODE#{code}"),
        Limit=1,
    )
    items = resp.get("Items") or []
    if not items:
        return error_response(404, "invalid_code", "No ASHA worker found for that code.")

    asha = from_ddb(items[0])
    asha_id = asha["ashaId"]
    linked_at = now_ms()

    table.put_item(
        Item=to_ddb(
            {
                "PK": f"ASHA#{asha_id}",
                "SK": f"FAMILY#{family_id}",
                "familyId": family_id,
                "linkedAt": linked_at,
                "consent": True,
            }
        )
    )
    table.put_item(
        Item=to_ddb(
            {
                "PK": f"FAMILY#{family_id}",
                "SK": "PROFILE",
                "familyId": family_id,
                "ashaId": asha_id,
                "linkedAt": linked_at,
            }
        )
    )

    return json_response(
        200,
        {
            "ashaId": asha_id,
            "ashaName": asha["name"],
            "ashaNameHi": asha.get("nameHi"),
            "village": asha["village"],
            "villageHi": asha.get("villageHi"),
            "code": asha["code"],
        },
    )


def _upload_reading_artifacts(
    family_id: str,
    reading_id: str,
    waveform: list[float] | None,
    waveform_hz: float | None,
    heatmap: list[float] | None,
    overlay_png: str | None,
) -> str | None:
    """Store waveform JSON and optional heat-overlay PNG in S3 (never raw video)."""
    bucket = os.environ.get("BUCKET_NAME")
    if not bucket:
        return None

    s3 = get_s3()
    prefix = f"readings/{family_id}/{reading_id}"
    waveform_key = f"{prefix}/waveform.json"

    payload = {
        "readingId": reading_id,
        "familyId": family_id,
        "waveformHz": waveform_hz,
        "waveform": waveform or [],
        "heatmap": heatmap or [],
    }
    s3.put_object(
        Bucket=bucket,
        Key=waveform_key,
        Body=json.dumps(payload).encode("utf-8"),
        ContentType="application/json",
    )

    if overlay_png and overlay_png.startswith("data:image/png;base64,"):
        b64_data = overlay_png.split(",", 1)[1]
        png_bytes = base64.b64decode(b64_data)
        s3.put_object(
            Bucket=bucket,
            Key=f"{prefix}/overlay.png",
            Body=png_bytes,
            ContentType="image/png",
        )

    return waveform_key


def _handle_reading(body: dict[str, Any]) -> dict[str, Any]:
    """Persist a breath-count reading (numbers, checklist, waveform only)."""
    reading_id = str(body.get("id") or "").strip()
    family_id = str(body.get("familyId") or "").strip()
    age_band = str(body.get("ageBand") or "").strip()
    level = str(body.get("level") or "").strip()

    if not reading_id or not family_id or not age_band or not level:
        return error_response(400, "invalid_request", "id, familyId, ageBand, and level are required.")

    created_at = int(body.get("createdAt") or now_ms())
    waveform = body.get("waveform")
    if isinstance(waveform, list) and len(waveform) > MAX_WAVEFORM_POINTS:
        waveform = waveform[:MAX_WAVEFORM_POINTS]

    s3_key = _upload_reading_artifacts(
        family_id=family_id,
        reading_id=reading_id,
        waveform=waveform if isinstance(waveform, list) else None,
        waveform_hz=body.get("waveformHz"),
        heatmap=body.get("heatmap") if isinstance(body.get("heatmap"), list) else None,
        overlay_png=body.get("overlayPng") if isinstance(body.get("overlayPng"), str) else None,
    )

    table = get_table()
    item = {
        "PK": f"FAMILY#{family_id}",
        "SK": f"READING#{iso_from_ms(created_at)}#{reading_id}",
        "readingId": reading_id,
        "familyId": family_id,
        "ageBand": age_band,
        "createdAt": created_at,
        "method": body.get("method", "camera"),
        "rate": body.get("rate"),
        "level": level,
        "status": body.get("status", "ok"),
        "cutoffBpm": body.get("cutoffBpm"),
        "dangerSigns": body.get("dangerSigns") or [],
        "quality": body.get("quality"),
        "s3Key": s3_key,
        "practice": bool(body.get("practice", False)),
    }
    table.put_item(Item=to_ddb(item))

    return json_response(200, {"id": reading_id, "s3Key": s3_key})


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    """API Gateway HTTP API v2 entry point for /link and /readings."""
    route_key = event.get("routeKey", "")
    raw_path = event.get("rawPath", "")
    method = event.get("requestContext", {}).get("http", {}).get("method", "")

    try:
        body = parse_body(event)
    except ValueError as exc:
        return error_response(400, "invalid_json", str(exc))

    if route_key == "POST /link" or (method == "POST" and raw_path.endswith("/link")):
        return _handle_link(body)
    if route_key == "POST /readings" or (method == "POST" and raw_path.endswith("/readings")):
        return _handle_reading(body)

    return error_response(404, "not_found", f"Unsupported route: {route_key or raw_path}")
