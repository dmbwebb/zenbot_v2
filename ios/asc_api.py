#!/usr/bin/env python3
"""Minimal App Store Connect API client for ZenBot TestFlight ops.
Usage:
  asc_api.py register-bundle        # register com.duncanwebb.zenbot bundle ID
  asc_api.py find-app               # look up the ZenBot app record
  asc_api.py setup-testers          # create internal beta group + ensure builds auto-distribute
  asc_api.py status                 # latest build processing state
Run with ~/.venvs/lifecoach/bin/python (needs pyjwt + cryptography + requests).
"""
import json
import sys
import time
from pathlib import Path

import jwt
import requests

KEY_ID = "3YYA8849WY"
ISSUER_ID = "d7915ba0-4ecc-493a-97b3-32aa61023bb0"
KEY_PATH = Path.home() / ".appstoreconnect/private_keys" / f"AuthKey_{KEY_ID}.p8"
BASE = "https://api.appstoreconnect.apple.com"
BUNDLE_ID = "com.duncanwebb.zenbot"
APP_NAME = "ZenBot"


def token():
    now = int(time.time())
    return jwt.encode(
        {"iss": ISSUER_ID, "iat": now, "exp": now + 1200, "aud": "appstoreconnect-v1"},
        KEY_PATH.read_text(),
        algorithm="ES256",
        headers={"kid": KEY_ID, "typ": "JWT"},
    )


def call(method, path, payload=None, params=None):
    resp = requests.request(
        method, f"{BASE}{path}",
        headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json"},
        json=payload, params=params, timeout=30,
    )
    if resp.status_code >= 400:
        sys.exit(f"{method} {path} -> {resp.status_code}\n{resp.text[:1200]}")
    return resp.json() if resp.text else {}


def register_bundle():
    existing = call("GET", "/v1/bundleIds", params={"filter[identifier]": BUNDLE_ID})
    if existing["data"]:
        print(f"bundle ID already registered: {existing['data'][0]['id']}")
        return
    out = call("POST", "/v1/bundleIds", {
        "data": {"type": "bundleIds", "attributes": {
            "identifier": BUNDLE_ID, "name": "ZenBot", "platform": "IOS"}}
    })
    print(f"registered: {out['data']['id']}")


def find_app():
    out = call("GET", "/v1/apps", params={"filter[bundleId]": BUNDLE_ID})
    if not out["data"]:
        print("NO_APP_RECORD")
        return None
    app = out["data"][0]
    print(f"app record: {app['id']} — {app['attributes']['name']} (sku {app['attributes'].get('sku')})")
    return app["id"]


def setup_testers():
    app_id = find_app()
    if not app_id:
        sys.exit("App record missing — create it in the ASC UI first.")
    groups = call("GET", f"/v1/apps/{app_id}/betaGroups")
    internal = [g for g in groups["data"] if g["attributes"]["isInternalGroup"]]
    if internal:
        group = internal[0]
        print(f"internal group exists: {group['attributes']['name']}")
    else:
        group = call("POST", "/v1/betaGroups", {
            "data": {"type": "betaGroups",
                     "attributes": {"name": "ZenBot Internal",
                                    "isInternalGroup": True,
                                    "hasAccessToAllBuilds": True},
                     "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}
        })["data"]
        print("created internal group with access to all builds")
    gid = group["id"]
    testers = call("GET", f"/v1/betaGroups/{gid}/betaTesters", params={"limit": 50})
    emails = [t["attributes"].get("email") for t in testers["data"]]
    print(f"testers in group: {emails}")
    return gid


def status():
    app_id = find_app()
    if not app_id:
        return
    builds = call("GET", "/v1/builds", params={
        "filter[app]": app_id, "sort": "-uploadedDate", "limit": "3",
        "fields[builds]": "version,processingState,uploadedDate,expired"})
    for b in builds["data"]:
        a = b["attributes"]
        print(f"build {a['version']}: {a['processingState']} (uploaded {a['uploadedDate']})")
    if not builds["data"]:
        print("no builds yet")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    {"register-bundle": register_bundle, "find-app": find_app,
     "setup-testers": setup_testers, "status": status}[cmd]()
