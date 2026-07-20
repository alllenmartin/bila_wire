import os
from dotenv import load_dotenv

load_dotenv()  # reads .env into os.environ for local dev


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "change-me")
    SQLALCHEMY_DATABASE_URI = os.environ.get("DATABASE_URL", "sqlite:///app.db")
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    # M-Pesa / Daraja
    MPESA_CONSUMER_KEY = os.environ.get("MPESA_CONSUMER_KEY")
    MPESA_CONSUMER_SECRET = os.environ.get("MPESA_CONSUMER_SECRET")
    MPESA_SHORTCODE = os.environ.get("MPESA_SHORTCODE", "174379")
    MPESA_PASSKEY = os.environ.get("MPESA_PASSKEY")
    MPESA_BASE_URL = os.environ.get("MPESA_BASE_URL", "https://sandbox.safaricom.co.ke")
    MPESA_CALLBACK_URL = os.environ.get("MPESA_CALLBACK_URL")

    # Billing platform
    BILLING_API_BASE = os.environ.get("BILLING_API_BASE", "http://127.0.0.1:8000")
    BILLING_API_TOKEN = os.environ.get("BILLING_API_TOKEN")

    @classmethod
    def validate(cls):
        """Fail loudly at startup rather than mysteriously at request time."""
        required = [
            "MPESA_CONSUMER_KEY",
            "MPESA_CONSUMER_SECRET",
            "MPESA_PASSKEY",
            "MPESA_CALLBACK_URL",
        ]
        missing = [name for name in required if not getattr(cls, name)]
        if missing:
            raise RuntimeError(
                f"Missing required environment variables: {', '.join(missing)}. "
                f"Copy .env.example to .env and fill them in."
            )

        if not cls.BILLING_API_TOKEN:
            import warnings

            warnings.warn(
                "BILLING_API_TOKEN is not set — voucher generation will fail with 401 "
                "once a payment completes. STK push itself will still work."
            )


class DevelopmentConfig(Config):
    DEBUG = True


class ProductionConfig(Config):
    DEBUG = False


config_by_name = {
    "development": DevelopmentConfig,
    "production": ProductionConfig,
}
