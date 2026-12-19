"""Lambda handler for Cognito-authenticated ASHA dashboard and alert actions."""

from __future__ import annotations

import json
from typing import Any

from boto3.dynamodb.conditions import Key

from common import (
    can_act_on_alert,
    error_response,
    from_ddb,
    get_sfn,
    is_anm,
    get_table,
    json_response,
    now_ms,
    parse_body,
    resolve_asha_from_claims,
    strip_alert,
    strip_profile,
    to_ddb,
)

ALLOWED_OUTCOMES = {"visited", "referred_phc", "at_hospital", "false_alarm"}


def _get_alert_by_id(table: Any, alert_id: str) -> dict[str, Any] | None:
    resp = table.query(
        IndexName="GSI2",
        KeyConditionExpression=Key("GSI2PK").eq(alert_id),
        Limit=1,
    )
    items = resp.get("Items") or []
    return from_ddb(items[0]) if items else None


def _list_alerts(table: Any, worker: dict[str, Any]) -> dict[str, Any]:
    """ASHA: her own alerts. ANM: alerts escalated to her from the ASHAs she supervises."""
    asha_ids = (worker.get("ashaIds") or []) if is_anm(worker) else [worker["ashaId"]]
    alerts: list[dict[str, Any]] = []
    for asha_id in asha_ids:
        resp = table.query(
            KeyConditionExpression=Key("PK").eq(f"ASHA#{asha_id}") & Key("SK").begins_with("ALERT#"),
            ScanIndexForward=False,
            Limit=50,
        )
        alerts.extend(strip_alert(from_ddb(it)) for it in (resp.get("Items") or []))
    if is_anm(worker):
        alerts = [
            a
            for a in alerts
            if a["status"] in ("escalated_anm", "unanswered") or a.get("ackBy") == worker["name"]
        ]
    alerts.sort(key=lambda a: a["createdAt"], reverse=True)
    return json_response(200, {"alerts": alerts[:50]})


def _list_followups(table: Any, asha_id: str) -> dict[str, Any]:
    resp = table.query(
        KeyConditionExpression=Key("PK").eq(f"ASHA#{asha_id}") & Key("SK").begins_with("FOLLOWUP#"),
        ScanIndexForward=True,
        Limit=50,
    )
    items = [from_ddb(it) for it in (resp.get("Items") or [])]
    followups = []
    for it in items:
        followups.append(
            {
                "id": it["followupId"],
                "alertId": it.get("alertId"),
                "readingId": it.get("readingId"),
                "familyId": it["familyId"],
                "ageBand": it["ageBand"],
                "level": it.get("level", "red"),
                "dueDate": it["dueDate"],
                "dueAt": it["dueAt"],
                "status": it.get("status", "due"),
                "createdAt": it["createdAt"],
                "outcome": it.get("outcome"),
                "outcomeAt": it.get("outcomeAt"),
                "alertStatus": it.get("alertStatus"),
            }
        )
    return json_response(200, {"followups": followups})


def _ack_alert(table: Any, asha: dict[str, Any], alert_id: str) -> dict[str, Any]:
    alert = _get_alert_by_id(table, alert_id)
    if not alert:
        return error_response(404, "not_found", "Alert not found.")
    if not can_act_on_alert(asha, alert):
        return error_response(403, "forbidden", "Alert belongs to another worker.")

    ack_at = alert.get("ackAt") or now_ms()
    ack_by = alert.get("ackBy") or asha["name"]
    task_token = alert.get("taskToken")

    table.update_item(
        Key={"PK": alert["PK"], "SK": alert["SK"]},
        UpdateExpression="SET #st = :st, ackAt = :at, ackBy = :by REMOVE taskToken",
        ExpressionAttributeNames={"#st": "status"},
        ExpressionAttributeValues=to_ddb(
            {
                ":st": "acknowledged",
                ":at": ack_at,
                ":by": ack_by,
            }
        ),
    )

    if task_token:
        sfn = get_sfn()
        try:
            sfn.send_task_success(
                taskToken=task_token,
                output=json.dumps({"acknowledged": True, "ackAt": ack_at, "ackBy": ack_by}),
            )
        except sfn.exceptions.TaskTimedOut:
            pass
        except sfn.exceptions.InvalidToken:
            pass

    return json_response(
        200,
        {
            "ok": True,
            "status": "acknowledged",
            "ackAt": ack_at,
            "ackBy": ack_by,
        },
    )


def _record_outcome(table: Any, asha: dict[str, Any], alert_id: str, body: dict[str, Any]) -> dict[str, Any]:
    outcome = str(body.get("outcome") or "").strip()
    if outcome not in ALLOWED_OUTCOMES:
        return error_response(400, "invalid_outcome", "Invalid outcome value.")

    alert = _get_alert_by_id(table, alert_id)
    if not alert:
        return error_response(404, "not_found", "Alert not found.")
    if not can_act_on_alert(asha, alert):
        return error_response(403, "forbidden", "Alert belongs to another worker.")

    at = now_ms()
    table.update_item(
        Key={"PK": alert["PK"], "SK": alert["SK"]},
        UpdateExpression="SET outcome = :o, outcomeAt = :at",
        ExpressionAttributeValues=to_ddb({":o": outcome, ":at": at}),
    )

    # Mark matching follow-up done if one exists
    f_resp = table.query(
        KeyConditionExpression=Key("PK").eq(f"ASHA#{alert['ashaId']}") & Key("SK").begins_with("FOLLOWUP#"),
    )
    for f_item in f_resp.get("Items") or []:
        if f_item.get("alertId") == alert_id:
            table.update_item(
                Key={"PK": f_item["PK"], "SK": f_item["SK"]},
                UpdateExpression="SET #st = :done, outcome = :o, outcomeAt = :at, alertStatus = :ast",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues=to_ddb(
                    {
                        ":done": "done",
                        ":o": outcome,
                        ":at": at,
                        ":ast": alert.get("status", "acknowledged"),
                    }
                ),
            )

    return json_response(200, {"ok": True, "outcome": outcome, "at": at})


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    """API Gateway HTTP API v2 entry point for Cognito-protected ASHA routes."""
    table = get_table()
    asha = resolve_asha_from_claims(table, event)
    if not asha:
        return error_response(401, "unauthorized", "Valid ASHA Cognito session required.")

    route_key = event.get("routeKey", "")
    raw_path = event.get("rawPath", "")
    method = event.get("requestContext", {}).get("http", {}).get("method", "")

    if route_key == "GET /asha/me" or (method == "GET" and raw_path.endswith("/asha/me")):
        return json_response(200, strip_profile(asha))

    if route_key == "GET /asha/alerts" or (method == "GET" and raw_path.endswith("/asha/alerts")):
        return _list_alerts(table, asha)

    if route_key == "GET /asha/followups" or (method == "GET" and raw_path.endswith("/asha/followups")):
        if is_anm(asha):
            return json_response(200, {"followups": []})
        return _list_followups(table, asha["ashaId"])

    alert_id = (event.get("pathParameters") or {}).get("id")
    if not alert_id and "/alerts/" in raw_path:
        parts = raw_path.strip("/").split("/")
        if len(parts) >= 3:
            alert_id = parts[1]

    if route_key == "POST /alerts/{id}/ack" or (method == "POST" and raw_path.endswith("/ack")):
        if not alert_id:
            return error_response(400, "invalid_request", "Missing alert id.")
        return _ack_alert(table, asha, alert_id)

    if route_key == "POST /alerts/{id}/outcome" or (method == "POST" and raw_path.endswith("/outcome")):
        if not alert_id:
            return error_response(400, "invalid_request", "Missing alert id.")
        try:
            body = parse_body(event)
        except ValueError as exc:
            return error_response(400, "invalid_json", str(exc))
        return _record_outcome(table, asha, alert_id, body)

    return error_response(404, "not_found", f"Unsupported route: {route_key or raw_path}")
