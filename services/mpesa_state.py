# Simple in-memory stores shared between mpesa_services.py and the mpesa
# routes blueprint. Replace both with real DB-backed lookups (e.g. columns
# on an Order/Payment model) before this goes to production — in-memory
# dicts reset on every restart and don't work across multiple workers/dynos.

# checkout_id -> plan_id (the order_id sent with the STK push), so the
# M-Pesa callback knows which plan to mint a voucher for once payment
# completes.
pending_pushes = {}

# checkout_id -> {"status": "completed" | "failed", "voucher_code": str | None}
stk_results = {}
