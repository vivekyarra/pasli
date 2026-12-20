"""Shared helpers for Pasli AWS Lambda handlers."""

from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key

_dynamodb = None
_s3 = None
_sfn = None
_sns = None
_scheduler = None


def get_table():
    """Return the DynamoDB Table resource for TABLE_NAME."""
    global _dynamodb
    if _dynamodb is None:
        _dynamodb = boto3.resource("dynamodb")
    return _dynamodb.Table(os.environ["TABLE_NAME"])


def get_s3():
    """Return a cached S3 client."""
    global _s3
    if _s3 is None:
        _s3 = boto3.client("s3")
    return _s3


def get_sfn():
    """Return a cached Step Functions client."""
    global _sfn
    if _sfn is None:
        _sfn = boto3.client("stepfunctions")
    return _sfn


def get_sns():
    """Return a cached SNS client."""
    global _sns
    if _sns is None:
        _sns = boto3.client("sns")
    return _sns


def get_scheduler():
    """Return a cached EventBridge Scheduler client."""
    global _scheduler
    if _scheduler is None:
        _scheduler = boto3.client("scheduler")
    return _scheduler


def now_ms() -> int:
    """Current UTC epoch in milliseconds."""
    return int(time.time() * 1000)


def iso_from_ms(ms: int) -> str:
    """Format epoch milliseconds as compact ISO-8601 UTC string."""
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def to_ddb(value: Any) -> Any:
    """Convert floats recursively to Decimal for DynamoDB."""
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: to_ddb(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [to_ddb(v) for v in value]
    return value


def from_ddb(value: Any) -> Any:
    """Convert DynamoDB Decimals recursively back to int/float."""
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, dict):
        return {k: from_ddb(v) for k, v in value.items()}
    if isinstance(value, list):
        return [from_ddb(v) for v in value]
    return value


def json_response(status_code: int, body: Any) -> dict[str, Any]:
    """Build an API Gateway HTTP API v2 JSON response."""
    return {
        "statusCode": status_code,
        "headers": {
            "content-type": "application/json",
            "cache-control": "no-store",
        },
        "body": json.dumps(from_ddb(body)),
    }


def error_response(status_code: int, code: str, message: str | None = None) -> dict[str, Any]:
    """Build a structured JSON error response matching httpBackend.ts."""
    return json_response(status_code, {"error": code, "message": message or code})


def parse_body(event: dict[str, Any]) -> dict[str, Any]:
    """Parse JSON request body from an API Gateway v2 event."""
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        import base64

        raw = base64.b64decode(raw).decode("utf-8")
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("JSON body must be an object")
    return data


def normalize_phone_last10(phone: str) -> str:
    """Return last 10 digits of a phone string for consistent lookup."""
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def resolve_asha_from_claims(table: Any, event: dict[str, Any]) -> dict[str, Any] | None:
    """Resolve the authenticated ASHA profile from API Gateway JWT claims."""
    claims = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )
    if not claims:
        return None

    asha_id = claims.get("custom:ashaId") or claims.get("ashaId")
    if asha_id:
        # A worker is either an ASHA or the ANM (nurse) who supervises several ASHAs.
        for prefix in ("ASHA", "ANM"):
            resp = table.get_item(Key={"PK": f"{prefix}#{asha_id}", "SK": "PROFILE"})
            item = resp.get("Item")
            if item:
                return from_ddb(item)

    phone = claims.get("phone_number") or claims.get("cognito:username") or ""
    last10 = normalize_phone_last10(phone)
    if last10:
        # Fallback: look up by phone attribute on ASHA profile via GSI1 if indexed or scan small ASHA set
        resp = table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(f"PHONE#{last10}"),
            Limit=1,
        )
        items = resp.get("Items") or []
        if items:
            return from_ddb(items[0])

    sub = claims.get("sub")
    if sub:
        resp = table.get_item(Key={"PK": f"ASHA#{sub}", "SK": "PROFILE"})
        item = resp.get("Item")
        if item:
            return from_ddb(item)

    return None


def strip_profile(item: dict[str, Any]) -> dict[str, Any]:
    """Convert a DynamoDB ASHA profile item to the public AshaProfile shape."""
    return {
        "id": item["ashaId"],
        "name": item["name"],
        "nameHi": item.get("nameHi"),
        "phone": item["phone"],
        "village": item["village"],
        "villageHi": item.get("villageHi"),
        "code": item["code"],
        "anmId": item["anmId"],
        "anmName": item["anmName"],
        "anmNameHi": item.get("anmNameHi"),
        "anmPhone": item["anmPhone"],
        "phcName": item["phcName"],
        "phcNameHi": item.get("phcNameHi"),
        "phcPhone": item["phcPhone"],
        "role": item.get("role", "asha"),
    }


def is_anm(worker: dict[str, Any]) -> bool:
    """True when the signed-in worker is an ANM (nurse) rather than an ASHA."""
    return worker.get("role") == "anm"


def can_act_on_alert(worker: dict[str, Any], alert: dict[str, Any]) -> bool:
    """An ASHA acts on her own alerts; an ANM on alerts of the ASHAs she supervises."""
    if alert.get("ashaId") == worker.get("ashaId"):
        return True
    return is_anm(worker) and alert.get("ashaId") in (worker.get("ashaIds") or [])


def strip_alert(item: dict[str, Any]) -> dict[str, Any]:
    """Convert a DynamoDB Alert item to AlertStatusResponse / AlertRecord (omits taskToken)."""
    out = {
        "id": item["alertId"],
        "status": item["status"],
        "familyId": item["familyId"],
        "ageBand": item["ageBand"],
        "dangerSigns": item.get("dangerSigns", []),
        "readings": item.get("readings", []),
        "ashaId": item["ashaId"],
        "ashaName": item["ashaName"],
        "ashaNameHi": item.get("ashaNameHi"),
        "anmName": item["anmName"],
        "anmNameHi": item.get("anmNameHi"),
        "anmPhone": item["anmPhone"],
        "phcName": item["phcName"],
        "phcNameHi": item.get("phcNameHi"),
        "phcPhone": item["phcPhone"],
        "createdAt": item["createdAt"],
        "ackDeadline": item["ackDeadline"],
        "anmDeadline": item["anmDeadline"],
        "ackAt": item.get("ackAt"),
        "ackBy": item.get("ackBy"),
        "outcome": item.get("outcome"),
        "outcomeAt": item.get("outcomeAt"),
        "escalationMode": item.get("escalationMode", "production"),
        "ackWindowSec": item.get("ackWindowSec", 1800),
        "level": item.get("level", "red"),
    }
    if "practice" in item:
        out["practice"] = item["practice"]
    if item.get("parentPhone"):
        out["parentPhone"] = item["parentPhone"]
    return out
