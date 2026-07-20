import os
from flask import Flask
from flask_cors import CORS

from config import config_by_name, Config
from extensions import db
from routes.mpesa_routes import mpesa_bp


def create_app(env_name=None):
    env_name = env_name or os.environ.get("FLASK_ENV", "development")
    app = Flask(__name__)
    app.config.from_object(config_by_name.get(env_name, config_by_name["development"]))

    # Fail fast if required M-Pesa env vars are missing, instead of
    # discovering it mid-request when a payment is being processed.
    Config.validate()

    db.init_app(app)

    # Lock CORS down to your actual frontend origin(s) in production —
    # "*" is fine for local dev only.
    CORS(app, resources={r"/*": {"origins": os.environ.get("CORS_ORIGINS", "*")}})

    app.register_blueprint(mpesa_bp)

    @app.get("/health")
    def health():
        return {"status": "ok"}

    with app.app_context():
        db.create_all()

    return app


app = create_app()

if __name__ == "__main__":
    app.run(debug=app.config.get("DEBUG", True), port=int(os.environ.get("PORT", 5000)))
