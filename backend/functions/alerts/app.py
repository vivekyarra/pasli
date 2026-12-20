"""Lambda handler for creating red alerts and polling alert status."""

from __future__ import annotations

import json
import os
from typing import Any

from boto3.dynamodb.conditions import Key

from common import (
    error_response,
    from_ddb,
    get_sfn,
    get_table,
    iso_from_ms,
    json_response,
    now_ms,
    parse_body,
    strip_alert,
    to_ddb,
)

FAST_ACK_SECONDS = int(os.environ.get("FAST_ACK_SECONDS", "30"))
PROD_ACK_SECONDS = int(os.environ.get("PROD_ACK_SECONDS", "1800"))


def _sanitize_readings(readings: Any) -> list[dict[str, Any]]:
    """Keep reading summaries compact in the Alert item (strip large overlayPng data URLs)."""
    if not isinstance(readings, list):
        return []
    cleaned = []
    for r in readings[:5]:
        if not isinstance(r, dict):
            continue
        copy = {k: v for k, v in r.items() if k != "overlayPng"}
        if isinstance(copy.get("waveform"), list) and len(copy["waveform"]) > 600:
            copy["waveform"] = copy["waveform"][:600]
        cleaned.append(copy)
    return cleaned


def _create_alert(body: dict[str, Any]) -> dict[str, Any]:
    """Create a red alert, persist it, and start the Step Functions escalation."""
    alert_id = str(body.get("id") or "").strip()
    family_id = str(body.get("familyId") or "").strip()
    age_band = str(body.get("ageBand") or "").strip()
    consent = body.get("consent") is True

    if not consent:
        return error_response(400, "consent_required", "Parent consent is required to alert ASHA.")
    if not alert_id or not family_id or not age_band:
        return error_response(400, "invalid_request", "id, familyId, and ageBand are required.")

    table = get_table()

    # Check if alert already exists (idempotent retry from offline queue)
    existing = table.query(
        IndexName="GSI2",
        KeyConditionExpression=Key("GSI2PK").eq(alert_id),
        Limit=1,
    )
    if existing.get("Items"):
        item = from_ddb(existing["Items"][0])
        return json_response(200, {"id": item["alertId"], "status": item["status"]})

    # Resolve linked ASHA
    fam_resp = table.get_item(Key={"PK": f"FAMILY#{family_id}", "SK": "PROFILE"})
    fam_item = fam_resp.get("Item")
    if not fam_item:
        return error_response(400, "not_linked", "Family is not linked to an ASHA worker.")

    asha_id = fam_item["ashaId"]
    asha_resp = table.get_item(Key={"PK": f"ASHA#{asha_id}", "SK": "PROFILE"})
    asha_item = asha_resp.get("Item")
    if not asha_item:
        return error_response(404, "asha_not_found", "Linked ASHA profile was not found.")
    asha = from_ddb(asha_item)

    created_at = int(body.get("createdAt") or now_ms())
    is_practice = bool(body.get("practice", False)) or os.environ.get("ESCALATION_MODE") == "fast"
    escalation_mode = "fast" if is_practice else "production"
    ack_window_sec = FAST_ACK_SECONDS if is_practice else PROD_ACK_SECONDS
    ack_deadline = created_at + ack_window_sec * 1000
    anm_deadline = ack_deadline + ack_window_sec * 1000

    sk = f"ALERT#{iso_from_ms(created_at)}#{alert_id}"
    alert_item = {
        "PK": f"ASHA#{asha_id}",
        "SK": sk,
        "GSI2PK": alert_id,
        "alertId": alert_id,
        "status": "notified_asha",
        "familyId": family_id,
        "ageBand": age_band,
        "level": "red",
        "dangerSigns": body.get("dangerSigns") or [],
        # Optional: the parent chose to share a number so the nurse can call back.
        "parentPhone": "".join(ch for ch in str(body.get("parentPhone") or "") if ch.isdigit())[-10:] or None,
        "readings": _sanitize_readings(body.get("readings")),
        "ashaId": asha_id,
        "ashaName": asha["name"],
        "ashaNameHi": asha.get("nameHi"),
        "anmName": asha["anmName"],
        "anmNameHi": asha.get("anmNameHi"),
        "anmPhone": asha["anmPhone"],
        "phcName": asha["phcName"],
        "phcNameHi": asha.get("phcNameHi"),
        "phcPhone": asha["phcPhone"],
        "createdAt": created_at,
        "ackDeadline": ack_deadline,
        "anmDeadline": anm_deadline,
        "escalationMode": escalation_mode,
        "ackWindowSec": ack_window_sec,
        "practice": bool(body.get("practice", False)),
    }
    table.put_item(Item=to_ddb(alert_item))

    sfn_arn = os.environ.get("STATE_MACHINE_ARN")
    if sfn_arn:
        sfn = get_sfn()
        sfn.start_execution(
            stateMachineArn=sfn_arn,
            name=f"pasli-{alert_id}"[:80],
            input=json.dumps(
                {
                    "alertId": alert_id,
                    "ashaId": asha_id,
                    "familyId": family_id,
                    "ageBand": age_band,
                    "ackWindowSec": ack_window_sec,
                    "escalationMode": escalation_mode,
                }
            ),
        )

    return json_response(201, {"id": alert_id, "status": "notified_asha"})


def _get_alert_status(alert_id: str) -> dict[str, Any]:
    """Return current escalation status for parent polling."""
    table = get_table()
    resp = table.query(
        IndexName="GSI2",
        KeyConditionExpression=Key("GSI2PK").eq(alert_id),
        Limit=1,
    )
    items = resp.get("Items") or []
    if not items:
        return error_response(404, "not_found", "Alert not found.")

    item = from_ddb(items[0])
    return json_response(200, strip_alert(item))


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    """API Gateway HTTP API v2 entry point for /alerts and /alerts/{id}/status."""
    route_key = event.get("routeKey", "")
    raw_path = event.get("rawPath", "")
    method = event.get("requestContext", {}).get("http", {}).get("method", "")

    if route_key == "POST /alerts" or (method == "POST" and raw_path.endswith("/alerts")):
        try:
            body = parse_body(event)
        except ValueError as exc:
            return error_response(400, "invalid_json", str(exc))
        return _create_alert(body)

    if route_key == "GET /alerts/{id}/status" or (method == "GET" and "/alerts/" in raw_path and raw_path.endswith("/status")):
        alert_id = (event.get("pathParameters") or {}).get("id")
        if not alert_id:
            parts = raw_path.strip("/").split("/")
            alert_id = parts[1] if len(parts) >= 3 else ""
        if not alert_id:
            return error_response(400, "invalid_request", "Missing alert id.")
        return _get_alert_status(alert_id)

    return error_response(404, "not_found", f"Unsupported route: {route_key or raw_path}")
