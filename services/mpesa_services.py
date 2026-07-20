from flask import jsonify, request, current_app
from datetime import datetime
from marshmallow import ValidationError
import requests
from sqlalchemy.exc import IntegrityError
import base64

from services.mpesa_state import pending_pushes


def get_access_token():
    cfg = current_app.config
    url = f"{cfg['MPESA_BASE_URL']}/oauth/v1/generate?grant_type=client_credentials"
    auth = (cfg["MPESA_CONSUMER_KEY"], cfg["MPESA_CONSUMER_SECRET"])
    try:
        response = requests.get(url, headers={"Content-Type": "application/json"}, auth=auth, timeout=10)
        response.raise_for_status()
        return response.json()["access_token"]
    except requests.exceptions.RequestException as e:
        current_app.logger.error(f"Failed to get M-Pesa access token: {e}")
        return None


def initiate_MPESA_push():
    try:
        request_form = request.form.to_dict() or request.get_json(silent=True)
        if not request_form:
            return jsonify({"error": "No input data provided"}), 400

        required_fields = {"phone_number", "amount", "order_id", "description"}
        missing = required_fields - request_form.keys()
        if missing:
            return jsonify({"error": f"Missing fields: {', '.join(missing)}"}), 400

        current_app.logger.info(f"Incoming STK push request: {request_form}")
        checkout_id = initiate_stk_push(**request_form)
        if not checkout_id:
            return jsonify({"error": "STK push failed"}), 502

        current_app.logger.info(f"STK push accepted, checkout_id={checkout_id}")
        return jsonify({"checkout_request_id": checkout_id}), 200
    except ValidationError as err:
        return jsonify(err.messages), 400
    except IntegrityError as e:
        return jsonify({"error": str(e)}), 500
    except Exception as e:
        current_app.logger.exception("Unexpected error initiating STK push")
        return jsonify({"error": str(e)}), 500


def initiate_stk_push(phone_number, amount, order_id, description):
    """Initiate STK push for M-Pesa payment."""
    cfg = current_app.config
    access_token = get_access_token()
    if not access_token:
        return None

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {access_token}",
    }
    timestamp = datetime.now().strftime("%Y%m%d%H%M%S")
    shortcode = cfg["MPESA_SHORTCODE"]
    passkey = cfg["MPESA_PASSKEY"]

    password = base64.b64encode(f"{shortcode}{passkey}{timestamp}".encode()).decode()

    payload = {
        "BusinessShortCode": shortcode,
        "Password": password,
        "Timestamp": timestamp,
        "TransactionType": "CustomerPayBillOnline",
        "Amount": int(amount),
        "PartyA": int(phone_number),
        "PartyB": shortcode,
        "PhoneNumber": int(phone_number),
        # This backend's OWN public URL — Safaricom calls it directly,
        # never the frontend.
        "CallBackURL": cfg["MPESA_CALLBACK_URL"],
        "AccountReference": order_id,
        "TransactionDesc": description or "Payment",
    }

    try:
        response = requests.post(
            f"{cfg['MPESA_BASE_URL']}/mpesa/stkpush/v1/processrequest",
            headers=headers,
            json=payload,
            timeout=10,
        )
    except requests.exceptions.RequestException as e:
        current_app.logger.error(f"STK push request failed: {e}")
        return None

    try:
        resp_json = response.json()
    except ValueError:
        current_app.logger.error(f"Failed to parse Safaricom response: {response.text}")
        return None

    checkout_id = resp_json.get("CheckoutRequestID")
    if not checkout_id:
        current_app.logger.error(f"No CheckoutRequestID in response: {resp_json}")
        return None

    # Remember which plan this checkout is for, so the callback can
    # mint a voucher for the right plan once payment is confirmed.
    pending_pushes[checkout_id] = order_id
    return checkout_id


def generate_voucher_for_plan(plan_id, checkout_id):
    """
    Mints a single voucher for the plan the customer just paid for, via the
    billing platform's Hotspot Module API, so the paid session can be
    redeemed through the exact same POST /api/v1/hotspot/auth/voucher flow
    a walk-up voucher uses.

    NOTE: confirm the actual response shape of
    POST /api/v1/hotspot/vouchers/generate with your billing platform and
    adjust the extraction below if needed — this defensively checks a few
    common spots for the generated code.
    """
    cfg = current_app.config
    if not cfg.get("BILLING_API_TOKEN"):
        current_app.logger.error(
            "BILLING_API_TOKEN is not set — cannot authenticate to billing platform"
        )
        return None

    try:
        res = requests.post(
            f"{cfg['BILLING_API_BASE']}/api/v1/hotspot/vouchers/generate",
            json={
                "plan_id": str(plan_id),
                "quantity": 1,
                "batch_label": f"mpesa-{checkout_id}",
            },
            headers={
                "ngrok-skip-browser-warning": "true",
                "Authorization": f"Bearer {cfg['BILLING_API_TOKEN']}",
            },
            timeout=10,
        )
        res.raise_for_status()
        body = res.json()
    except requests.exceptions.HTTPError as e:
        if res.status_code == 401:
            current_app.logger.error(
                "Voucher generation got 401 — BILLING_API_TOKEN is missing, wrong, or expired"
            )
        else:
            current_app.logger.error(f"Voucher generation failed: {e}")
        return None
    except requests.exceptions.RequestException as e:
        current_app.logger.error(f"Voucher generation failed: {e}")
        return None

    data = body.get("data", body)
    vouchers = data.get("vouchers") or data.get("codes") or []
    if not vouchers:
        current_app.logger.error(f"Voucher generate response had no vouchers: {body}")
        return None

    first = vouchers[0]
    return first.get("code") if isinstance(first, dict) else first
