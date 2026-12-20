"""Unit tests for Pasli Lambda handlers (readings, alerts, asha, escalation)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

import pytest

FUNCTIONS_DIR = Path(__file__).resolve().parent.parent / "functions"
if str(FUNCTIONS_DIR) not in sys.path:
    sys.path.insert(0, str(FUNCTIONS_DIR))

import common  # noqa: E402
from readings import app as readings_app  # noqa: E402
from alerts import app as alerts_app  # noqa: E402
from asha import app as asha_app  # noqa: E402
from escalation import app as escalation_app  # noqa: E402


class MemoryTable:
    """Minimal in-memory DynamoDB single-table stand-in supporting PK/SK, GSI1, GSI2."""

    def __init__(self) -> None:
        self.items: dict[tuple[str, str], dict[str, Any]] = {}

    def put_item(self, Item: dict[str, Any]) -> None:
        self.items[(Item["PK"], Item["SK"])] = dict(Item)

    def get_item(self, Key: dict[str, str]) -> dict[str, Any]:
        item = self.items.get((Key["PK"], Key["SK"]))
        return {"Item": dict(item)} if item else {}

    def update_item(
        self,
        Key: dict[str, str],
        UpdateExpression: str,
        ExpressionAttributeValues: dict[str, Any] | None = None,
        ExpressionAttributeNames: dict[str, str] | None = None,
    ) -> None:
        item = self.items[(Key["PK"], Key["SK"])]
        vals = ExpressionAttributeValues or {}
        names = ExpressionAttributeNames or {}

        # Parse simple SET ... REMOVE ... expressions used by handlers
        set_part = UpdateExpression
        remove_part = ""
        if " REMOVE " in UpdateExpression:
            set_part, remove_part = UpdateExpression.split(" REMOVE ", 1)
        if set_part.startswith("SET "):
            for assign in set_part[4:].split(","):
                lhs, rhs = [s.strip() for s in assign.split("=", 1)]
                attr = names.get(lhs, lhs)
                if rhs.startswith("if_not_exists("):
                    inner = rhs[len("if_not_exists(") : -1]
                    target_attr, val_key = [s.strip() for s in inner.split(",", 1)]
                    if target_attr not in item or item[target_attr] is None:
                        item[attr] = vals[val_key]
                else:
                    item[attr] = vals[rhs]
        if remove_part:
            for rem in remove_part.split(","):
                item.pop(rem.strip(), None)

    def query(self, **kwargs: Any) -> dict[str, Any]:
        index_name = kwargs.get("IndexName")
        scan_forward = kwargs.get("ScanIndexForward", True)
        limit = kwargs.get("Limit", 100)

        # Extract condition values from boto3 ConditionBase if needed; for tests we inspect all items
        cond = kwargs["KeyConditionExpression"]
        expr = cond.get_expression()
        values = expr["values"]

        matched: list[dict[str, Any]] = []
        if index_name == "GSI1":
            target = values[1]
            matched = [dict(it) for it in self.items.values() if it.get("GSI1PK") == target]
        elif index_name == "GSI2":
            target = values[1]
            matched = [dict(it) for it in self.items.values() if it.get("GSI2PK") == target]
        else:
            if expr["operator"] == "AND":
                pk_val = values[0].get_expression()["values"][1]
                sk_prefix = values[1].get_expression()["values"][1]
                matched = [
                    dict(it)
                    for it in self.items.values()
                    if it["PK"] == pk_val and it["SK"].startswith(sk_prefix)
                ]
            else:
                pk_val = values[1]
                matched = [dict(it) for it in self.items.values() if it["PK"] == pk_val]

        matched.sort(key=lambda x: x["SK"], reverse=not scan_forward)
        return {"Items": matched[:limit]}


class MemoryS3:
    def __init__(self) -> None:
        self.objects: dict[tuple[str, str], bytes] = {}

    def put_object(self, Bucket: str, Key: str, Body: bytes, **_kwargs: Any) -> None:
        self.objects[(Bucket, Key)] = Body


class MemorySFN:
    def __init__(self) -> None:
        self.started: list[dict[str, Any]] = []
        self.acked: list[dict[str, Any]] = []

    class exceptions:
        class TaskTimedOut(Exception):
            pass

        class InvalidToken(Exception):
            pass

    def start_execution(self, **kwargs: Any) -> dict[str, str]:
        self.started.append(kwargs)
        return {"executionArn": "arn:aws:states:ap-south-1:123:execution:pasli:1"}

    def send_task_success(self, **kwargs: Any) -> None:
        self.acked.append(kwargs)


class MemorySNS:
    def __init__(self) -> None:
        self.messages: list[dict[str, Any]] = []

    def publish(self, **kwargs: Any) -> dict[str, str]:
        self.messages.append(kwargs)
        return {"MessageId": "msg-1"}


class MemoryScheduler:
    def __init__(self) -> None:
        self.schedules: list[dict[str, Any]] = []

    def create_schedule(self, **kwargs: Any) -> dict[str, str]:
        self.schedules.append(kwargs)
        return {"ScheduleArn": "arn:aws:scheduler:ap-south-1:123:schedule/default/pasli-fu"}


@pytest.fixture()
def env(monkeypatch: pytest.MonkeyPatch):
    table = MemoryTable()
    s3 = MemoryS3()
    sfn = MemorySFN()
    sns = MemorySNS()
    scheduler = MemoryScheduler()

    # Variant ASHA profile
    table.put_item(
        Item={
            "PK": "ASHA#asha_sunita",
            "SK": "PROFILE",
            "GSI1PK": "CODE#ASHA01",
            "ashaId": "asha_sunita",
            "name": "Sunita Devi",
            "nameHi": "सुनीता देवी",
            "phone": "9876543210",
            "village": "Rampur",
            "villageHi": "रामपुर",
            "code": "ASHA01",
            "anmId": "anm_meena",
            "anmName": "Meena Kumari",
            "anmPhone": "9876500001",
            "phcName": "Rampur PHC",
            "phcPhone": "108",
        }
    )

    monkeypatch.setenv("TABLE_NAME", "PasliTable")
    monkeypatch.setenv("BUCKET_NAME", "pasli-bucket")
    monkeypatch.setenv("STATE_MACHINE_ARN", "arn:aws:states:ap-south-1:123:stateMachine:pasli")
    monkeypatch.setenv("SCHEDULER_ROLE_ARN", "arn:aws:iam::123:role/scheduler")
    monkeypatch.setenv("SELF_FUNCTION_ARN", "arn:aws:lambda:ap-south-1:123:function:escalation")

    monkeypatch.setattr(common, "get_table", lambda: table)
    monkeypatch.setattr(common, "get_s3", lambda: s3)
    monkeypatch.setattr(common, "get_sfn", lambda: sfn)
    monkeypatch.setattr(common, "get_sns", lambda: sns)
    monkeypatch.setattr(common, "get_scheduler", lambda: scheduler)

    monkeypatch.setattr(readings_app, "get_table", lambda: table)
    monkeypatch.setattr(readings_app, "get_s3", lambda: s3)
    monkeypatch.setattr(alerts_app, "get_table", lambda: table)
    monkeypatch.setattr(alerts_app, "get_sfn", lambda: sfn)
    monkeypatch.setattr(asha_app, "get_table", lambda: table)
    monkeypatch.setattr(asha_app, "get_sfn", lambda: sfn)
    monkeypatch.setattr(escalation_app, "get_table", lambda: table)
    monkeypatch.setattr(escalation_app, "get_sns", lambda: sns)
    monkeypatch.setattr(escalation_app, "get_scheduler", lambda: scheduler)

    return {"table": table, "s3": s3, "sfn": sfn, "sns": sns, "scheduler": scheduler}


def _asha_event(route_key: str, path: str, method: str = "GET", body: dict[str, Any] | None = None, path_params: dict[str, str] | None = None) -> dict[str, Any]:
    return {
        "routeKey": route_key,
        "rawPath": path,
        "pathParameters": path_params or {},
        "requestContext": {
            "http": {"method": method},
            "authorizer": {"jwt": {"claims": {"custom:ashaId": "asha_sunita"}}},
        },
        "body": json.dumps(body) if body is not None else None,
    }


def test_full_parent_to_asha_ack_outcome_flow(env):
    # 1. Link family
    res = readings_app.handler(
        {
            "routeKey": "POST /link",
            "rawPath": "/link",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps({"code": "asha01", "familyId": "fam_1", "consent": True}),
        },
        None,
    )
    assert res["statusCode"] == 200
    assert json.loads(res["body"])["ashaId"] == "asha_sunita"

    # 2. Save reading with waveform & overlayPng
    res = readings_app.handler(
        {
            "routeKey": "POST /readings",
            "rawPath": "/readings",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps(
                {
                    "id": "rd_1",
                    "familyId": "fam_1",
                    "ageBand": "2_11_months",
                    "createdAt": 1766100000000,
                    "method": "camera",
                    "rate": 54,
                    "level": "red",
                    "status": "fast_confirmed",
                    "cutoffBpm": 50,
                    "dangerSigns": [],
                    "waveform": [0.1, 0.2, -0.1],
                    "waveformHz": 15,
                    "overlayPng": "data:image/png;base64,iVBORw0KGgo=",
                }
            ),
        },
        None,
    )
    assert res["statusCode"] == 200
    assert ("pasli-bucket", "readings/fam_1/rd_1/waveform.json") in env["s3"].objects
    assert ("pasli-bucket", "readings/fam_1/rd_1/overlay.png") in env["s3"].objects

    # 3. Create red alert
    res = alerts_app.handler(
        {
            "routeKey": "POST /alerts",
            "rawPath": "/alerts",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps(
                {
                    "id": "al_1",
                    "familyId": "fam_1",
                    "ageBand": "2_11_months",
                    "level": "red",
                    "dangerSigns": [],
                    "readings": [],
                    "consent": True,
                    "createdAt": 1766100005000,
                    "practice": True,
                }
            ),
        },
        None,
    )
    assert res["statusCode"] == 201
    assert len(env["sfn"].started) == 1

    # 4. Step Functions notifies ASHA and stores taskToken
    esc_res = escalation_app.handler(
        {
            "action": "notify_asha",
            "alertId": "al_1",
            "ashaId": "asha_sunita",
            "taskToken": "tok-asha-1",
        },
        None,
    )
    assert esc_res["smsSent"] is True
    assert len(env["sns"].messages) == 1

    # 5. Parent polls alert status (taskToken must be stripped)
    status_res = alerts_app.handler(
        {
            "routeKey": "GET /alerts/{id}/status",
            "rawPath": "/alerts/al_1/status",
            "pathParameters": {"id": "al_1"},
            "requestContext": {"http": {"method": "GET"}},
        },
        None,
    )
    assert status_res["statusCode"] == 200
    status_body = json.loads(status_res["body"])
    assert status_body["status"] == "notified_asha"
    assert "taskToken" not in status_body

    # 6. ASHA lists alerts & acknowledges
    list_res = asha_app.handler(_asha_event("GET /asha/alerts", "/asha/alerts"), None)
    assert list_res["statusCode"] == 200
    assert len(json.loads(list_res["body"])["alerts"]) == 1

    ack_res = asha_app.handler(
        _asha_event("POST /alerts/{id}/ack", "/alerts/al_1/ack", "POST", {}, {"id": "al_1"}),
        None,
    )
    assert ack_res["statusCode"] == 200
    assert json.loads(ack_res["body"])["status"] == "acknowledged"
    assert env["sfn"].acked[0]["taskToken"] == "tok-asha-1"

    # 7. Step Functions schedules day-3 follow-up
    fu_res = escalation_app.handler({"action": "schedule_followup", "alertId": "al_1"}, None)
    assert fu_res["scheduled"] is True
    assert len(env["scheduler"].schedules) == 1

    # 8. ASHA records outcome -> follow-up marked done
    out_res = asha_app.handler(
        _asha_event(
            "POST /alerts/{id}/outcome",
            "/alerts/al_1/outcome",
            "POST",
            {"outcome": "visited"},
            {"id": "al_1"},
        ),
        None,
    )
    assert out_res["statusCode"] == 200
    fu_list = asha_app.handler(_asha_event("GET /asha/followups", "/asha/followups"), None)
    followups = json.loads(fu_list["body"])["followups"]
    assert len(followups) == 1
    assert followups[0]["status"] == "done"
    assert followups[0]["outcome"] == "visited"


def test_escalation_timeout_to_anm_and_unanswered(env):
    readings_app.handler(
        {
            "routeKey": "POST /link",
            "rawPath": "/link",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps({"code": "ASHA01", "familyId": "fam_2", "consent": True}),
        },
        None,
    )
    alerts_app.handler(
        {
            "routeKey": "POST /alerts",
            "rawPath": "/alerts",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps(
                {
                    "id": "al_2",
                    "familyId": "fam_2",
                    "ageBand": "under_2_months",
                    "level": "red",
                    "dangerSigns": ["cannot_drink"],
                    "readings": [],
                    "consent": True,
                    "createdAt": 1766100010000,
                }
            ),
        },
        None,
    )

    escalation_app.handler(
        {"action": "notify_anm", "alertId": "al_2", "taskToken": "tok-anm-2"},
        None,
    )
    status_res = alerts_app.handler(
        {
            "routeKey": "GET /alerts/{id}/status",
            "rawPath": "/alerts/al_2/status",
            "pathParameters": {"id": "al_2"},
            "requestContext": {"http": {"method": "GET"}},
        },
        None,
    )
    assert json.loads(status_res["body"])["status"] == "escalated_anm"

    escalation_app.handler({"action": "mark_unanswered", "alertId": "al_2"}, None)
    status_res = alerts_app.handler(
        {
            "routeKey": "GET /alerts/{id}/status",
            "rawPath": "/alerts/al_2/status",
            "pathParameters": {"id": "al_2"},
            "requestContext": {"http": {"method": "GET"}},
        },
        None,
    )
    assert json.loads(status_res["body"])["status"] == "unanswered"


def test_link_requires_consent_and_valid_code(env):
    no_consent = readings_app.handler(
        {
            "routeKey": "POST /link",
            "rawPath": "/link",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps({"code": "ASHA01", "familyId": "fam_3", "consent": False}),
        },
        None,
    )
    assert no_consent["statusCode"] == 400

    bad_code = readings_app.handler(
        {
            "routeKey": "POST /link",
            "rawPath": "/link",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps({"code": "ZZZZ99", "familyId": "fam_3", "consent": True}),
        },
        None,
    )
    assert bad_code["statusCode"] == 404


def test_state_machine_keeps_alert_fields_after_acknowledgement():
    """The ack output must not replace the workflow input, or RecordAck cannot find the alert."""
    asl_path = Path(__file__).resolve().parent.parent / "statemachine" / "escalation.asl.json"
    asl = json.loads(asl_path.read_text(encoding="utf-8"))
    for state in ("NotifyASHA", "NotifyANM"):
        assert asl["States"][state].get("ResultPath") == "$.ack", state
        assert asl["States"][state]["Next"] == "RecordAck"
    # Every task that is followed by another must also keep the input intact.
    assert asl["States"]["RecordAck"].get("ResultPath") == "$.recordAck"
    # RecordAck and ScheduleFollowUp read these from the preserved input.
    for state in ("RecordAck", "ScheduleFollowUp"):
        payload = asl["States"][state]["Parameters"]["Payload"]
        assert payload["alertId.$"] == "$.alertId"


def _worker_event(worker_id: str, route_key: str, path: str, method: str = "GET", path_params: dict[str, str] | None = None) -> dict[str, Any]:
    return {
        "routeKey": route_key,
        "rawPath": path,
        "pathParameters": path_params or {},
        "requestContext": {
            "http": {"method": method},
            "authorizer": {"jwt": {"claims": {"custom:ashaId": worker_id}}},
        },
        "body": "{}",
    }


def test_anm_can_see_and_acknowledge_escalated_alert(env):
    table = common.get_table()
    table.put_item(
        Item={
            "PK": "ANM#anm_meena",
            "SK": "PROFILE",
            "ashaId": "anm_meena",
            "role": "anm",
            "ashaIds": ["asha_sunita"],
            "name": "Meena Kumari",
            "phone": "9876500001",
            "village": "Rampur",
            "code": "",
            "anmId": "anm_meena",
            "anmName": "Meena Kumari",
            "anmPhone": "9876500001",
            "phcName": "Rampur PHC",
            "phcPhone": "108",
        }
    )
    link = readings_app.handler(
        {"routeKey": "POST /link", "rawPath": "/link", "requestContext": {"http": {"method": "POST"}},
         "body": json.dumps({"code": "ASHA01", "familyId": "fam_anm", "consent": True})}, None)
    assert link["statusCode"] == 200
    created = alerts_app.handler(
        {"routeKey": "POST /alerts", "rawPath": "/alerts", "requestContext": {"http": {"method": "POST"}},
         "body": json.dumps({"id": "alert_anm_1", "familyId": "fam_anm", "ageBand": "m2to11", "consent": True})}, None)
    assert created["statusCode"] == 201

    # Before escalation the ANM sees nothing.
    listed = json.loads(asha_app.handler(_worker_event("anm_meena", "GET /asha/alerts", "/asha/alerts"), None)["body"])
    assert listed["alerts"] == []

    escalation_app.handler({"action": "notify_anm", "alertId": "alert_anm_1", "taskToken": "tok-anm"}, None)
    listed = json.loads(asha_app.handler(_worker_event("anm_meena", "GET /asha/alerts", "/asha/alerts"), None)["body"])
    assert [a["id"] for a in listed["alerts"]] == ["alert_anm_1"]

    ack = asha_app.handler(
        _worker_event("anm_meena", "POST /alerts/{id}/ack", "/alerts/alert_anm_1/ack", "POST", {"id": "alert_anm_1"}), None)
    assert ack["statusCode"] == 200
    body = json.loads(ack["body"])
    assert body["status"] == "acknowledged" and body["ackBy"] == "Meena Kumari"

    # A stranger ANM who does not supervise this ASHA is refused.
    table.put_item(Item={**table.get_item(Key={"PK": "ANM#anm_meena", "SK": "PROFILE"})["Item"],
                         "PK": "ANM#anm_other", "ashaId": "anm_other", "ashaIds": []})
    denied = asha_app.handler(
        _worker_event("anm_other", "POST /alerts/{id}/ack", "/alerts/alert_anm_1/ack", "POST", {"id": "alert_anm_1"}), None)
    assert denied["statusCode"] == 403


def test_parent_phone_travels_with_the_alert(env):
    link = readings_app.handler(
        {"routeKey": "POST /link", "rawPath": "/link", "requestContext": {"http": {"method": "POST"}},
         "body": json.dumps({"code": "ASHA01", "familyId": "fam_phone", "consent": True})}, None)
    assert link["statusCode"] == 200
    created = alerts_app.handler(
        {"routeKey": "POST /alerts", "rawPath": "/alerts", "requestContext": {"http": {"method": "POST"}},
         "body": json.dumps({"id": "alert_phone_1", "familyId": "fam_phone", "ageBand": "m2to11",
                             "consent": True, "parentPhone": "+91 98765-43210"})}, None)
    assert created["statusCode"] == 201
    status = json.loads(alerts_app.handler(
        {"routeKey": "GET /alerts/{id}/status", "rawPath": "/alerts/alert_phone_1/status",
         "pathParameters": {"id": "alert_phone_1"}, "requestContext": {"http": {"method": "GET"}}}, None)["body"])
    assert status["parentPhone"] == "9876543210"

    # without a number the field is simply absent
    alerts_app.handler(
        {"routeKey": "POST /alerts", "rawPath": "/alerts", "requestContext": {"http": {"method": "POST"}},
         "body": json.dumps({"id": "alert_phone_2", "familyId": "fam_phone", "ageBand": "m2to11", "consent": True})}, None)
    status2 = json.loads(alerts_app.handler(
        {"routeKey": "GET /alerts/{id}/status", "rawPath": "/alerts/alert_phone_2/status",
         "pathParameters": {"id": "alert_phone_2"}, "requestContext": {"http": {"method": "GET"}}}, None)["body"])
    assert "parentPhone" not in status2
