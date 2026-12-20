"""Lambda handler for Step Functions escalation tasks and EventBridge day-3 follow-ups."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from boto3.dynamodb.conditions import Key

from common import (
    from_ddb,
    get_scheduler,
    get_sns,
    get_table,
    now_ms,
    to_ddb,
)

FOLLOW_UP_DAYS = int(os.environ.get("FOLLOW_UP_DAYS", "3"))


def _get_alert_by_id(table: Any, alert_id: str) -> dict[str, Any] | None:
    resp = table.query(
        IndexName="GSI2",
        KeyConditionExpression=Key("GSI2PK").eq(alert_id),
        Limit=1,
    )
    items = resp.get("Items") or []
    return from_ddb(items[0]) if items else None


def _send_sms(phone: str | None, message: str) -> bool:
    """Publish SMS via SNS. Logs and returns False on sandbox/DLT failure without crashing."""
    if not phone:
        return False
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) == 10:
        e164 = f"+91{digits}"
    elif phone.startswith("+"):
        e164 = phone
    else:
        e164 = f"+{digits}"

    try:
        sns = get_sns()
        sns.publish(
            PhoneNumber=e164,
            Message=message,
            MessageAttributes={
                "AWS.SNS.SMS.SMSType": {"DataType": "String", "StringValue": "Transactional"}
            },
        )
        return True
    except Exception as exc:  # pragma: no cover - defensive for AWS sandbox limits
        print(f"SNS publish skipped/failed for {e164}: {exc}")
        return False


def _notify_asha(event: dict[str, Any]) -> dict[str, Any]:
    """Store taskToken on the Alert item and send SMS to the linked ASHA worker."""
    table = get_table()
    alert_id = event["alertId"]
    task_token = event["taskToken"]

    alert = _get_alert_by_id(table, alert_id)
    if not alert:
        raise RuntimeError(f"Alert {alert_id} not found")

    table.update_item(
        Key={"PK": alert["PK"], "SK": alert["SK"]},
        UpdateExpression="SET taskToken = :tt, #st = :st",
        ExpressionAttributeNames={"#st": "status"},
        ExpressionAttributeValues=to_ddb({":tt": task_token, ":st": "notified_asha"}),
    )

    asha_resp = table.get_item(Key={"PK": f"ASHA#{alert['ashaId']}", "SK": "PROFILE"})
    asha = from_ddb(asha_resp.get("Item") or {})
    sms_sent = _send_sms(
        asha.get("phone"),
        f"Pasli RED alert ({alert['ageBand']}). Please check app & acknowledge."
        + (f" Parent: +91{alert['parentPhone']}." if alert.get("parentPhone") else "")
        + f" ID: {alert_id[:8]}",
    )
    return {"notified": "asha", "smsSent": sms_sent}


def _notify_anm(event: dict[str, Any]) -> dict[str, Any]:
    """Escalate to the ANM after ASHA timeout, store new taskToken, and send SMS."""
    table = get_table()
    alert_id = event["alertId"]
    task_token = event["taskToken"]

    alert = _get_alert_by_id(table, alert_id)
    if not alert:
        raise RuntimeError(f"Alert {alert_id} not found")

    table.update_item(
        Key={"PK": alert["PK"], "SK": alert["SK"]},
        UpdateExpression="SET taskToken = :tt, #st = :st",
        ExpressionAttributeNames={"#st": "status"},
        ExpressionAttributeValues=to_ddb({":tt": task_token, ":st": "escalated_anm"}),
    )

    sms_sent = _send_sms(
        alert.get("anmPhone"),
        f"Pasli ESCALATION: ASHA did not ack red alert ({alert['ageBand']}). Please respond. ID: {alert_id[:8]}",
    )
    return {"notified": "anm", "smsSent": sms_sent}


def _record_ack(event: dict[str, Any]) -> dict[str, Any]:
    """Ensure Alert status is acknowledged after waitForTaskToken succeeds."""
    table = get_table()
    alert = _get_alert_by_id(table, event["alertId"])
    if not alert:
        return {"ok": False}
    if alert.get("status") != "acknowledged":
        table.update_item(
            Key={"PK": alert["PK"], "SK": alert["SK"]},
            UpdateExpression="SET #st = :st, ackAt = if_not_exists(ackAt, :at)",
            ExpressionAttributeNames={"#st": "status"},
            ExpressionAttributeValues=to_ddb({":st": "acknowledged", ":at": now_ms()}),
        )
    return {"ok": True, "alertId": event["alertId"]}


def _schedule_followup(event: dict[str, Any]) -> dict[str, Any]:
    """Create day-3 follow-up item in DynamoDB and one-off EventBridge Scheduler job."""
    table = get_table()
    alert_id = event["alertId"]
    alert = _get_alert_by_id(table, alert_id)
    if not alert:
        return {"scheduled": False}

    created_ms = now_ms()
    due_dt = datetime.fromtimestamp(created_ms / 1000, tz=timezone.utc) + timedelta(days=FOLLOW_UP_DAYS)
    due_date = due_dt.strftime("%Y-%m-%d")
    due_at = int(due_dt.timestamp() * 1000)
    followup_id = f"fu_{alert_id}"

    table.put_item(
        Item=to_ddb(
            {
                "PK": f"ASHA#{alert['ashaId']}",
                "SK": f"FOLLOWUP#{due_date}#{alert_id}",
                "followupId": followup_id,
                "alertId": alert_id,
                "familyId": alert["familyId"],
                "ageBand": alert["ageBand"],
                "level": alert.get("level", "red"),
                "dueDate": due_date,
                "dueAt": due_at,
                "status": "due",
                "createdAt": created_ms,
                "alertStatus": alert.get("status", "acknowledged"),
            }
        )
    )

    role_arn = os.environ.get("SCHEDULER_ROLE_ARN")
    fn_arn = os.environ.get("SELF_FUNCTION_ARN")
    if role_arn and fn_arn:
        scheduler = get_scheduler()
        schedule_expr = f"at({due_dt.strftime('%Y-%m-%dT%H:%M:%S')})"
        try:
            scheduler.create_schedule(
                Name=f"pasli-fu-{alert_id}"[:64],
                ScheduleExpression=schedule_expr,
                ScheduleExpressionTimezone="UTC",
                FlexibleTimeWindow={"Mode": "OFF"},
                ActionAfterCompletion="DELETE",
                Target={
                    "Arn": fn_arn,
                    "RoleArn": role_arn,
                    "Input": json.dumps(
                        {
                            "action": "trigger_followup",
                            "ashaId": alert["ashaId"],
                            "alertId": alert_id,
                            "dueDate": due_date,
                        }
                    ),
                },
            )
        except Exception as exc:  # pragma: no cover
            print(f"Scheduler create_schedule failed: {exc}")

    return {"scheduled": True, "followupId": followup_id, "dueDate": due_date}


def _mark_unanswered(event: dict[str, Any]) -> dict[str, Any]:
    """Mark alert unanswered after ANM timeout so parent screen shows 108 + PHC."""
    table = get_table()
    alert = _get_alert_by_id(table, event["alertId"])
    if not alert:
        return {"ok": False}

    table.update_item(
        Key={"PK": alert["PK"], "SK": alert["SK"]},
        UpdateExpression="SET #st = :st REMOVE taskToken",
        ExpressionAttributeNames={"#st": "status"},
        ExpressionAttributeValues=to_ddb({":st": "unanswered"}),
    )
    return {"ok": True, "status": "unanswered"}


def _trigger_followup(event: dict[str, Any]) -> dict[str, Any]:
    """Send day-3 follow-up SMS reminder if the follow-up is still due."""
    table = get_table()
    asha_id = event["ashaId"]
    alert_id = event["alertId"]
    due_date = event["dueDate"]

    resp = table.get_item(Key={"PK": f"ASHA#{asha_id}", "SK": f"FOLLOWUP#{due_date}#{alert_id}"})
    item = from_ddb(resp.get("Item") or {})
    if not item or item.get("status") != "due":
        return {"reminded": False}

    asha_resp = table.get_item(Key={"PK": f"ASHA#{asha_id}", "SK": "PROFILE"})
    asha = from_ddb(asha_resp.get("Item") or {})
    sent = _send_sms(
        asha.get("phone"),
        f"Pasli day-3 follow-up due for {item.get('ageBand', 'child')} (alert {alert_id[:8]}). Please recheck.",
    )
    return {"reminded": sent}


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    """Dispatch Step Functions and EventBridge Scheduler escalation actions."""
    action = event.get("action")
    if action == "notify_asha":
        return _notify_asha(event)
    if action == "notify_anm":
        return _notify_anm(event)
    if action == "record_ack":
        return _record_ack(event)
    if action == "schedule_followup":
        return _schedule_followup(event)
    if action == "mark_unanswered":
        return _mark_unanswered(event)
    if action == "trigger_followup":
        return _trigger_followup(event)
    raise ValueError(f"Unknown escalation action: {action}")
