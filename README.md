# M-Pesa STK Push Backend

Flask service that initiates Safaricom Daraja STK push payments, listens for
the payment callback, and mints a voucher from a separate billing platform
once payment is confirmed.

## Setup

```bash
python3 -m venv venv
source venv/bin/activate        # venv\Scripts\activate on Windows
pip install -r requirements.txt

cp .env.example .env
# then edit .env with real Daraja credentials + your ngrok callback URL
```

## Run

```bash
python app.py
# or, for production-style serving:
gunicorn -w 2 -b 0.0.0.0:5000 "app:app"
```

`app.py` will raise a clear `RuntimeError` at startup if any required
`.env` variable is missing, instead of failing silently mid-request.

## Endpoints

| Method | Path                  | Purpose                                   |
|--------|-----------------------|--------------------------------------------|
| GET    | `/health`             | Liveness check                             |
| POST   | `/stk-push`           | Kick off an STK push (`phone_number`, `amount`, `order_id`, `description`) |
| GET    | `/stk-push/status`    | Poll payment status by `checkout_request_id` |
| POST   | `/mpesa/callback`     | Webhook Safaricom calls with the result (point `MPESA_CALLBACK_URL` at this, via ngrok in dev) |

Note: the original `/stk-push` GET handler (which just returned a plain
"Method is Not Allowed" string) was dropped — Flask already returns a
proper 405 for unregistered methods, so this route now only accepts POST.

## Project layout

```
app.py               # app factory + entrypoint
config.py            # env-based config, validated at startup
extensions.py        # shared SQLAlchemy instance
services/
  mpesa_services.py  # Daraja API calls, voucher minting
  mpesa_state.py      # in-memory checkout tracking (dev only, see below)
routes/
  mpesa_routes.py     # blueprint: /stk-push, /mpesa/callback, /stk-push/status
```

## Known limitations to fix before production

1. **In-memory state.** `pending_pushes` and `stk_results` in
   `services/mpesa_state.py` are plain dicts — they reset on every restart
   and won't work if you scale to multiple gunicorn workers or dynos.
   Replace with a DB table (e.g. columns on an `Order`/`Payment` model,
   using the already-wired `db` from `extensions.py`).
2. **Voucher response shape is guessed.** `generate_voucher_for_plan`
   defensively probes a couple of likely keys (`data.vouchers`,
   `data.codes`) since the billing platform's docs don't show the actual
   response body — confirm the real shape and tighten this up.
3. **CORS is wide open (`*`) by default.** Set `CORS_ORIGINS` in `.env` to
   your actual frontend origin before deploying.
4. **Rotate the Daraja sandbox credentials** that were previously
   hardcoded in source — treat anything that was committed or pasted
   anywhere as compromised.
