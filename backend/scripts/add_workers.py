#!/usr/bin/env python3
"""Variant a deployed Pasli stack with one ASHA worker and her ANM (nurse).

Creates, idempotently:
  * the ASHA and ANM profile items in DynamoDB (with the link code index), and
  * a Cognito user for each, with a permanent password.

Usage:
  python backend/scripts/add_workers.py --stack-name pasli --profile <aws profile> \
      --nurse-phone 98XXXXXXXX --doctor-phone 98XXXXXXXX --password 'ChooseOne123'

Use the team's own phone numbers: SNS sends the alert SMS to them.
The password is never stored by this script; pass it on the command line or
set PASLI_WORKER_PASSWORD.
"""
from __future__ import annotations

import argparse
import os
import sys

import boto3


def e164(phone: str) -> str:
    digits = "".join(ch for ch in phone if ch.isdigit())
    return f"+91{digits}" if len(digits) == 10 else f"+{digits}"


def stack_outputs(session: boto3.session.Session, stack: str) -> dict[str, str]:
    cfn = session.client("cloudformation")
    outs = cfn.describe_stacks(StackName=stack)["Stacks"][0].get("Outputs", [])
    return {o["OutputKey"]: o["OutputValue"] for o in outs}


def ensure_user(idp, pool_id: str, phone: str, worker_id: str, password: str) -> None:
    username = e164(phone)
    attrs = [
        {"Name": "phone_number", "Value": username},
        {"Name": "phone_number_verified", "Value": "true"},
        {"Name": "custom:ashaId", "Value": worker_id},
    ]
    try:
        idp.admin_create_user(
            UserPoolId=pool_id, Username=username, UserAttributes=attrs, MessageAction="SUPPRESS"
        )
        print(f"  created Cognito user {username}")
    except idp.exceptions.UsernameExistsException:
        idp.admin_update_user_attributes(UserPoolId=pool_id, Username=username, UserAttributes=attrs)
        print(f"  Cognito user {username} already exists; attributes updated")
    idp.admin_set_user_password(UserPoolId=pool_id, Username=username, Password=password, Permanent=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--stack-name", default="pasli")
    ap.add_argument("--region", default=None)
    ap.add_argument("--profile", default=None, help="AWS CLI profile to use (overrides AWS_PROFILE and AWS_DEFAULT_PROFILE)")
    ap.add_argument("--nurse-phone", "--asha-phone", dest="asha_phone", required=True, help="the nurse who gets the alert first")
    ap.add_argument("--doctor-phone", "--anm-phone", dest="anm_phone", required=True, help="the doctor it goes to next")
    ap.add_argument("--password", default=os.environ.get("PASLI_WORKER_PASSWORD"))
    ap.add_argument("--code", default="NURSE1", help="6-character code families use to link")
    ap.add_argument("--asha-name", default="Sunita Devi")
    ap.add_argument("--asha-name-hi", default="सुनीता देवी")
    ap.add_argument("--anm-name", default="Meena Kumari")
    ap.add_argument("--anm-name-hi", default="मीना कुमारी")
    ap.add_argument("--village", default="Rampur")
    ap.add_argument("--village-hi", default="रामपुर")
    ap.add_argument("--phc-name", default="Rampur PHC")
    ap.add_argument("--phc-name-hi", default="रामपुर प्राथमिक स्वास्थ्य केंद्र")
    ap.add_argument("--phc-phone", default="108")
    args = ap.parse_args()
    if not args.password or len(args.password) < 8:
        print("A password of at least 8 characters (letters and numbers) is required.", file=sys.stderr)
        return 2

    session = boto3.session.Session(profile_name=args.profile, region_name=args.region)
    out = stack_outputs(session, args.stack_name)
    table = session.resource("dynamodb").Table(out["TableName"])
    idp = session.client("cognito-idp")

    code = args.code.strip().upper()
    asha_id = f"asha_{code.lower()}"
    anm_id = f"anm_{code.lower()}"
    asha_phone = "".join(c for c in args.asha_phone if c.isdigit())[-10:]
    anm_phone = "".join(c for c in args.anm_phone if c.isdigit())[-10:]

    shared = {
        "village": args.village,
        "villageHi": args.village_hi,
        "anmId": anm_id,
        "anmName": args.anm_name,
        "anmNameHi": args.anm_name_hi,
        "anmPhone": anm_phone,
        "phcName": args.phc_name,
        "phcNameHi": args.phc_name_hi,
        "phcPhone": args.phc_phone,
    }
    table.put_item(
        Item={
            "PK": f"ASHA#{asha_id}",
            "SK": "PROFILE",
            "GSI1PK": f"CODE#{code}",
            "ashaId": asha_id,
            "role": "asha",
            "name": args.asha_name,
            "nameHi": args.asha_name_hi,
            "phone": asha_phone,
            "code": code,
            **shared,
        }
    )
    table.put_item(
        Item={
            "PK": f"ANM#{anm_id}",
            "SK": "PROFILE",
            "ashaId": anm_id,
            "role": "anm",
            "ashaIds": [asha_id],
            "name": args.anm_name,
            "nameHi": args.anm_name_hi,
            "phone": anm_phone,
            "code": "",
            **shared,
        }
    )
    print(f"Profiles written to {out['TableName']} (link code {code})")

    ensure_user(idp, out["UserPoolId"], asha_phone, asha_id, args.password)
    ensure_user(idp, out["UserPoolId"], anm_phone, anm_id, args.password)

    print("\nDone. Put these in web/.env and rebuild the web app:")
    print(f"  VITE_API_URL={out['ApiUrl']}")
    print(f"  VITE_COGNITO_CLIENT_ID={out['CognitoClientId']}")
    print(f"  VITE_COGNITO_REGION={session.region_name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
