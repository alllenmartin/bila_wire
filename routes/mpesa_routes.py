from flask import Blueprint, request, jsonify, current_app
from services.mpesa_services import initiate_MPESA_push, generate_voucher_for_plan
from services.mpesa_state import stk_results, pending_pushes

mpesa_bp = Blueprint("stk-push", __name__)


@mpesa_bp.route("/stk-push/status", methods=["GET"])
def stk_push_status():
    checkout_id = request.args.get("checkout_request_id")
    if not checkout_id:
        return jsonify({"error": "Missing checkout_request_id"}), 400
    result = stk_results.get(checkout_id, {"status": "pending", "voucher_code": None})
    return jsonify(result), 200


@mpesa_bp.route("/mpesa/callback", methods=["POST"])
def mpesa_callback():
    data = request.get_json(force=True, silent=True) or {}
    stk_callback = data.get("Body", {}).get("stkCallback", {})
    checkout_id = stk_callback.get("CheckoutRequestID")
    result_code = stk_callback.get("ResultCode")

    if checkout_id:
        if result_code == 0:
            plan_id = pending_pushes.get(checkout_id)
            voucher_code = generate_voucher_for_plan(plan_id, checkout_id) if plan_id else None
            stk_results[checkout_id] = {"status": "completed", "voucher_code": voucher_code}
        else:
            current_app.logger.info(f"STK push failed for {checkout_id}: result_code={result_code}")
            stk_results[checkout_id] = {"status": "failed", "voucher_code": None}
    else:
        current_app.logger.warning(f"M-Pesa callback missing CheckoutRequestID: {data}")

    # Always ack the callback with ResultCode 0, or Safaricom will retry it.
    return jsonify({"ResultCode": 0, "ResultDesc": "Callback received successfully"})


@mpesa_bp.route("/stk-push", methods=["POST"])
def initiate_transaction():
    return initiate_MPESA_push()
